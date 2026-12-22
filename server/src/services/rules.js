/*
 * FAIR-QUEUE WORKFLOW ENGINE (Milestone 2, Phase 4 advanced feature)
 * -----------------------------------------------------------------
 * Business rules that run on the server, so they can't be skipped by
 * editing the page, and that hold even when requests arrive at once:
 *
 *  1. "On my way" check: once a waiting customer has
 *     RULES.confirmWhenPeopleAhead or fewer people ahead, they are asked
 *     to confirm. The ask is recorded with a time.
 *  2. Move back: no confirmation within RULES.confirmWindowMinutes moves
 *     them to the back of their group (joined_at reset).
 *  3. Automatic no-show: after RULES.maxMoveBacks move-backs the ticket
 *     becomes a no-show.
 *  4. Strikes: RULES.strikeLimit no-shows within RULES.strikeWindowDays
 *     pause walk-in joining for RULES.blockDays (priority still allowed).
 *  5. Priority cap: at most RULES.maxPriorityWaiting priority customers
 *     waiting per barber (enforced in the join route under the same lock).
 *
 * Every change is written to queue_events with actor "system" and the
 * reason, so owners and graders can see why a ticket changed.
 *
 * Concurrency: all changes to one barber's queue happen while holding
 * that barber's row lock (SELECT ... FOR UPDATE), so two requests can't
 * read the same queue and both act on it.
 */
import { FEATURES, RULES } from "../../../shared/rules.js";
import { log } from "../logger.js";
import { pool, withTransaction } from "../db.js";
import { notifyLine } from "./push.js";
import { activeEntriesByBarber } from "./queueData.js";
import { orderQueue } from "../../../shared/queue.js";

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

// Serializes all queue changes for one barber until the transaction ends.
export async function lockBarber(client, barberId) {
  const { rows } = await client.query("SELECT id, shop_id, name, active, break_started_at, break_until FROM barbers WHERE id = $1 FOR UPDATE", [barberId]);
  return rows[0] || null;
}

/*
 * Ends a break, if there is one: its length is taken off the time of whoever
 * is in the chair. The caller holds the barber lock.
 */
export async function endBreak(client, barberId, now) {
  await client.query(
    `UPDATE queue_entries e
        SET paused_ms = e.paused_ms + GREATEST(0, EXTRACT(EPOCH FROM ($2::timestamptz - GREATEST(e.started_at, b.break_started_at))) * 1000)::int
       FROM barbers b
      WHERE b.id = $1 AND e.barber_id = b.id AND e.status = 'in_chair' AND b.break_started_at IS NOT NULL`,
    [barberId, new Date(now)],
  );
  const { rowCount } = await client.query("UPDATE barbers SET break_started_at = NULL, break_until = NULL WHERE id = $1 AND break_started_at IS NOT NULL", [barberId]);
  return rowCount > 0;
}

export async function recordEvent(client, { entryId, barberId, actor, actorUserId = null, action, details = {}, at }) {
  await client.query(
    `INSERT INTO queue_events (entry_id, barber_id, actor, actor_user_id, action, details, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [entryId, barberId, actor, actorUserId, action, JSON.stringify(details), new Date(at)],
  );
}

/*
 * Clears tickets left open after closing time, so tomorrow starts empty:
 * someone "in the chair" for hours was served, someone waiting since
 * yesterday went home (no strike, it's nobody's fault).
 */
async function closeLeftovers(client, barberId, now) {
  const { rows } = await client.query(
    `SELECT id, status FROM queue_entries
      WHERE barber_id = $1
        AND ((status = 'in_chair' AND started_at < $2) OR (status = 'waiting' AND joined_at < $3))`,
    [barberId, new Date(now - RULES.chairLeftoverHours * 60 * MIN), new Date(now - RULES.waitingLeftoverHours * 60 * MIN)],
  );
  // A break nobody ended is over by now too.
  await client.query("UPDATE barbers SET break_started_at = NULL, break_until = NULL WHERE id = $1 AND break_started_at < $2", [barberId, new Date(now - RULES.chairLeftoverHours * 60 * MIN)]);
  for (const row of rows) {
    const served = row.status === "in_chair";
    await client.query("UPDATE queue_entries SET status = $2, finished_at = $3 WHERE id = $1", [row.id, served ? "served" : "cancelled", new Date(now)]);
    await recordEvent(client, { entryId: row.id, barberId, actor: "system", action: served ? "served" : "left", details: { reason: "day_end" }, at: now });
  }
  return rows.length;
}

/*
 * Applies rules 1 to 3 to one barber's queue. The caller must already hold
 * the barber lock (lockBarber) inside a transaction. Returns the number of
 * tickets changed. Pure decisions use the same ordering as the frontend.
 */
export async function applyConfirmationRules(client, barberId, now) {
  let changes = await closeLeftovers(client, barberId, now);
  const byBarber = await activeEntriesByBarber(client, [barberId]);
  const entries = byBarber.get(barberId) || [];

  // A move-back reorders the queue, so re-check from the top. The guard
  // stops a loop even if data were inconsistent.
  for (let guard = 0; guard < 50; guard++) {
    const ordered = orderQueue(entries);
    let reshuffled = false;

    for (let index = 0; index < ordered.length; index++) {
      const e = ordered[index];
      if (e.status !== "waiting" || e.confirmedAt || index > RULES.confirmWhenPeopleAhead) continue;

      if (!e.confirmRequestedAt) {
        e.confirmRequestedAt = now;
        await client.query("UPDATE queue_entries SET confirm_requested_at = $2 WHERE id = $1", [e.id, new Date(now)]);
        await recordEvent(client, {
          entryId: e.id,
          barberId,
          actor: "system",
          action: "confirm_requested",
          details: { peopleAhead: index, windowMinutes: RULES.confirmWindowMinutes },
          at: now,
        });
        changes++;
        continue;
      }

      if (!FEATURES.autoMoveBack) continue; // asked, but only the barber moves people
      if (now - e.confirmRequestedAt <= RULES.confirmWindowMinutes * MIN) continue;

      // Deadline passed without a confirmation.
      e.movedBack += 1;
      e.confirmRequestedAt = null;
      if (e.movedBack >= RULES.maxMoveBacks) {
        e.status = "no_show";
        await client.query(
          `UPDATE queue_entries
              SET status = 'no_show', finished_at = $2, moved_back = $3, confirm_requested_at = NULL
            WHERE id = $1`,
          [e.id, new Date(now), e.movedBack],
        );
        await recordEvent(client, {
          entryId: e.id,
          barberId,
          actor: "system",
          action: "auto_no_show",
          details: { reason: "no_confirmation", movedBack: e.movedBack },
          at: now,
        });
      } else {
        e.joinedAt = now;
        await client.query(
          `UPDATE queue_entries SET joined_at = $2, moved_back = $3, confirm_requested_at = NULL WHERE id = $1`,
          [e.id, new Date(now), e.movedBack],
        );
        await recordEvent(client, {
          entryId: e.id,
          barberId,
          actor: "system",
          action: "moved_back",
          details: { reason: "no_confirmation", movedBack: e.movedBack, movesLeft: RULES.maxMoveBacks - e.movedBack },
          at: now,
        });
      }
      changes++;
      reshuffled = true;
      break; // order changed: start again
    }
    if (!reshuffled) break;
  }
  return changes;
}

/*
 * Runs the rules for the given barbers (all barbers if null), one short
 * transaction per barber. Called before queue reads, so pages are always
 * up to date even when the host has put the background timer to sleep,
 * and by the background timer in index.js.
 */
export async function sweep(barberIds = null, now = Date.now()) {
  // One read finds the barbers whose queue has something to change (usually
  // none), so browsing doesn't lock every queue in turn. The rules decide
  // again under the lock; this only has to never miss one.
  const { rows: due } = await pool.query(
    `SELECT DISTINCT barber_id AS id
       FROM (SELECT *, ROW_NUMBER() OVER (
                      PARTITION BY barber_id
                      ORDER BY (status = 'in_chair') DESC, (type = 'priority') DESC, joined_at) - 1 AS ahead
               FROM queue_entries
              WHERE status IN ('waiting', 'in_chair') AND ($1::int[] IS NULL OR barber_id = ANY($1::int[]))) q
      WHERE (status = 'in_chair' AND started_at < $2)
         OR (status = 'waiting' AND joined_at < $3)
         OR (status = 'waiting' AND confirmed_at IS NULL AND ahead <= $4
             AND (confirm_requested_at IS NULL OR ($6 AND confirm_requested_at < $5)))
     UNION SELECT id FROM barbers WHERE break_started_at < $2 AND ($1::int[] IS NULL OR id = ANY($1::int[]))`,
    [
      barberIds,
      new Date(now - RULES.chairLeftoverHours * 60 * MIN),
      new Date(now - RULES.waitingLeftoverHours * 60 * MIN),
      RULES.confirmWhenPeopleAhead,
      new Date(now - RULES.confirmWindowMinutes * MIN),
      FEATURES.autoMoveBack,
    ],
  );
  const ids = due.map((r) => r.id);
  let total = 0;
  for (const barberId of ids.sort((a, b) => a - b)) {
    const changes = await withTransaction(async (client) => {
      if (!(await lockBarber(client, barberId))) return 0;
      return applyConfirmationRules(client, barberId, now);
    });
    if (changes) await notifyLine(barberId);
    total += changes;
  }
  if (total) log.info("fair-queue rules applied", { changes: total });
  return total;
}

// Rule 4: no-shows in the last strikeWindowDays for this account.
// Guests have no account, so their strikes follow the number they typed.
export async function strikeStatus(db, user, now) {
  const since = new Date(now - RULES.strikeWindowDays * DAY);
  const { rows } = await db.query(
    `SELECT finished_at FROM queue_entries
      WHERE (user_id = $1 OR ($3 AND phone = $4 AND user_id IN (SELECT id FROM users WHERE NOT verified)))
        AND status = 'no_show' AND finished_at >= $2
      ORDER BY finished_at DESC`,
    [user.id, since, user.verified === false, user.phone],
  );
  const latest = rows[0] ? new Date(rows[0].finished_at).getTime() : null;
  const blockedUntil = rows.length >= RULES.strikeLimit ? latest + RULES.blockDays * DAY : null;
  return {
    strikes: rows.length,
    limit: RULES.strikeLimit,
    windowDays: RULES.strikeWindowDays,
    blocked: blockedUntil !== null && now < blockedUntil,
    blockedUntil,
  };
}
