/*
 * Shop dashboard: owner accounts only, and only their own shop. The shop
 * comes from the logged-in account, never from the request, so an owner
 * can't open or change another shop's queue by editing an id.
 */
import { Router } from "express";
import { pool, shared, withTransaction } from "../db.js";
import { ApiError, requireId } from "../errors.js";
import { requireRole } from "../middleware/auth.js";
import { barberQueue } from "../services/queueData.js";
import { notifyLine } from "../services/push.js";
import { applyConfirmationRules, endBreak, lockBarber, recordEvent, sweep } from "../services/rules.js";
import { barberSummaries, confirmState, eventView, publicQueueEntry } from "../services/views.js";
import { cairoNow } from "../../../shared/hours.js";
import { chairOverdue, chairTime, maskName } from "../../../shared/queue.js";
import { validateName } from "../../../shared/validation.js";

const router = Router();
const owner = requireRole("owner");

// GET /api/queue: every barber's live queue in the owner's shop, plus recent activity.
router.get("/queue", owner, async (req, res, next) => {
  try {
    const shopId = req.user.shop_id;
    // The list of what happened is only read while the screen shows it.
    const withActivity = req.query.activity !== "0";
    res.json(await shared(`queue:${shopId}:${withActivity}`, 20, () => shopQueue(shopId, withActivity)));
  } catch (err) {
    next(err);
  }
});

async function shopQueue(shopId, withActivity) {
  const now = Date.now();
  const shop = await pool.query(`SELECT id, name, area, address, name_ar AS "nameAr", area_ar AS "areaAr" FROM shops WHERE id = $1`, [shopId]);
  if (!shop.rows[0]) throw new ApiError(404, `No shop with id ${shopId}.`);

  const ids = await pool.query("SELECT id FROM barbers WHERE shop_id = $1 AND active", [shopId]);
  await sweep(ids.rows.map((r) => r.id), now);

  const [list, served, activity, services] = await Promise.all([
    barberSummaries(pool, { shopId }, now),
    pool.query(
      `SELECT e.barber_id, COUNT(*) AS n FROM queue_entries e JOIN barbers b ON b.id = e.barber_id
        WHERE b.shop_id = $1 AND e.status = 'served' AND e.finished_at >= $2
        GROUP BY e.barber_id`,
      [shopId, now - cairoNow(now).minute * 60 * 1000 - (now % 60000)],
    ),
    !withActivity ? { rows: [] } : pool.query(
      `SELECT ev.*, e.customer_name, b.name AS barber_name, b.name_ar AS barber_name_ar
         FROM barbers b
         -- Each barber's latest few first, so old events are never read.
         CROSS JOIN queue_events ev ON ev.id IN (SELECT id FROM queue_events WHERE barber_id = b.id ORDER BY id DESC LIMIT 30)
         JOIN queue_entries e ON e.id = ev.entry_id
        WHERE b.shop_id = $1
        ORDER BY ev.id DESC LIMIT 30`,
      [shopId],
    ),
    pool.query(
      `SELECT s.id, s.barber_id AS "barberId", s.name, s.name_ar AS "nameAr", s.duration, s.price
         FROM services s JOIN barbers b ON b.id = s.barber_id WHERE b.shop_id = $1 AND s.active ORDER BY s.id`,
      [shopId],
    ),
  ]);
  const servedBy = new Map(served.rows.map((r) => [r.barber_id, r.n]));

  return {
    shop: shop.rows[0],
    barbers: list.map(({ summary, queue }) => ({
      ...summary,
      queue: queue.map((e) => ({
        ...publicQueueEntry(e),
        customerName: e.customerName,
        phone: e.phone, // for the WhatsApp and call buttons, only while they're in line
        contacted: e.contacted,
        lang: e.lang,
        source: e.source,
        joinedAt: e.joinedAt,
        startedAt: e.startedAt,
        duration: e.duration,
        workedMs: e.startedAt ? chairTime(e, now) : null,
        overdue: chairOverdue(e, now),
        confirm: confirmState(e, now),
      })),
      services: services.rows.filter((s) => s.barberId === summary.id),
      servedToday: servedBy.get(summary.id) || 0,
    })),
    activity: activity.rows.map(eventView),
  };
}

// Allowed dashboard moves: waiting -> in chair or no-show; in chair -> served.
const TRANSITIONS = {
  waiting: { in_chair: "seated", no_show: "no_show" },
  in_chair: { served: "served" },
};

// POST /api/queue/update  { entryId, status }
router.post("/queue/update", owner, async (req, res, next) => {
  try {
    const id = requireId(req.body.entryId, "Ticket number");
    const now = Date.now();
    const notFound = new ApiError(404, `No ticket #${id} in your shop.`);

    const found = await pool.query(
      `SELECT e.barber_id FROM queue_entries e JOIN barbers b ON b.id = e.barber_id WHERE e.id = $1 AND b.shop_id = $2`,
      [id, req.user.shop_id],
    );
    if (!found.rows[0]) throw notFound;

    const result = await withTransaction(async (client) => {
      const barberId = found.rows[0].barber_id;
      await lockBarber(client, barberId);
      const { rows } = await client.query("SELECT * FROM queue_entries WHERE id = $1", [id]);
      const entry = rows[0];
      if (!entry) throw notFound;

      const action = TRANSITIONS[entry.status]?.[req.body.status];
      if (!action) {
        if (!["in_chair", "served", "no_show"].includes(req.body.status)) {
          throw new ApiError(400, 'Status must be "in_chair", "served" or "no_show".');
        }
        throw new ApiError(409, `Ticket #${id} is ${entry.status.replace("_", " ")}, so it can't be marked ${req.body.status.replace("_", " ")}.`);
      }

      if (req.body.status === "in_chair") {
        const busy = await client.query("SELECT 1 FROM queue_entries WHERE barber_id = $1 AND status = 'in_chair'", [barberId]);
        if (busy.rowCount) throw new ApiError(409, "Finish the customer in the chair before seating the next one.");
        await client.query("UPDATE queue_entries SET status = 'in_chair', started_at = $2 WHERE id = $1", [id, new Date(now)]);
      } else {
        await client.query("UPDATE queue_entries SET status = $2, finished_at = $3 WHERE id = $1", [id, req.body.status, new Date(now)]);
      }
      await recordEvent(client, { entryId: id, barberId, actor: "owner", actorUserId: req.user.id, action, at: now });
      await applyConfirmationRules(client, barberId, now); // everyone behind moved up
      return { id, status: req.body.status, customerName: maskName(entry.customer_name), at: now };
    });
    await notifyLine(found.rows[0].barber_id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// Locks one of this owner's barbers; anyone else's answers 404.
async function lockOwnBarber(client, user, value) {
  const barber = await lockBarber(client, requireId(value, "Barber id"));
  if (!barber?.active || barber.shop_id !== user.shop_id) throw new ApiError(404, "No such barber in your shop.");
  return barber;
}

async function seat(client, user, barberId, entryId, now) {
  await client.query("UPDATE queue_entries SET status = 'in_chair', started_at = $2 WHERE id = $1", [entryId, new Date(now)]);
  await recordEvent(client, { entryId, barberId, actor: "owner", actorUserId: user.id, action: "seated", at: now });
}

/*
 * POST /api/queue/next  { barberId, currentId, outcome }
 * One tap: finish whoever is in the chair and seat the next in line.
 * currentId is who the barber's screen showed in the chair (null = empty), so
 * a double tap, or two phones on one shop, can't skip a customer.
 * outcome "no_show" is for someone who was called but isn't there.
 */
router.post("/queue/next", owner, async (req, res, next) => {
  try {
    const now = Date.now();
    const outcome = req.body.outcome ?? "served";
    if (!["served", "no_show"].includes(outcome)) throw new ApiError(400, 'Outcome must be "served" or "no_show".');
    const result = await withTransaction(async (client) => {
      const barber = await lockOwnBarber(client, req.user, req.body.barberId);
      await applyConfirmationRules(client, barber.id, now);
      const before = await barberQueue(client, barber.id, now);
      const current = before.find((e) => e.status === "in_chair") || null;
      if ((current?.id ?? null) !== (req.body.currentId ?? null)) {
        throw new ApiError(409, "The queue just changed. Check it and tap again.");
      }
      await endBreak(client, barber.id, now); // working again
      if (current) {
        await client.query("UPDATE queue_entries SET status = $2, finished_at = $3 WHERE id = $1", [current.id, outcome, new Date(now)]);
        await recordEvent(client, { entryId: current.id, barberId: barber.id, actor: "owner", actorUserId: req.user.id, action: outcome, at: now });
      }
      const upNext = before.find((e) => e.status === "waiting") || null;
      if (upNext) await seat(client, req.user, barber.id, upNext.id, now);
      await applyConfirmationRules(client, barber.id, now); // everyone moved up: ask the new second in line
      return { finishedId: current?.id ?? null, seatedId: upNext?.id ?? null, at: now };
    });
    await notifyLine(Number(req.body.barberId));
    res.json(result);
  } catch (err) {
    next(err);
  }
});

/*
 * POST /api/queue/undo  { barberId, at }
 * Takes back one tap on Next, New customer or Not here. `at` is the time that
 * tap answered with: everything it changed carries exactly that time, so we
 * can find it all and check that nothing has happened to it since.
 */
const UNDO_MS = 60 * 1000; // the button shows for 10 seconds; the rest is for slow phones
router.post("/queue/undo", owner, async (req, res, next) => {
  try {
    const { at } = req.body;
    if (!Number.isSafeInteger(at)) throw new ApiError(400, "Nothing to undo.");
    const tooLate = new ApiError(409, "It's too late to undo that. The queue has changed.");
    const now = Date.now();
    if (at > now || now - at > UNDO_MS) throw tooLate;
    const same = (value) => !!value && new Date(value).getTime() === at;

    const barberId = await withTransaction(async (client) => {
      const barber = await lockOwnBarber(client, req.user, req.body.barberId);
      const { rows } = await client.query(
        `SELECT ev.action, e.id, e.user_id, e.status, e.started_at, e.finished_at
           FROM queue_events ev JOIN queue_entries e ON e.id = ev.entry_id
          WHERE ev.barber_id = $1 AND ev.created_at = $2 AND ev.actor = 'owner' AND ev.action IN ('joined', 'seated', 'served', 'no_show')`,
        [barber.id, new Date(at)],
      );
      const added = rows.find((r) => r.action === "joined");
      const seated = rows.find((r) => r.action === "seated");
      const finished = rows.find((r) => r.action === "served" || r.action === "no_show");
      if (!rows.length) throw tooLate;
      if (seated && !(seated.status === "in_chair" && same(seated.started_at))) throw tooLate;

      if (added) {
        // Never a real customer, so nothing of them stays, not even in the owner's numbers.
        if (!seated && added.status !== "waiting") throw tooLate;
        await client.query("DELETE FROM queue_entries WHERE id = $1", [added.id]);
        return barber.id;
      }
      if (seated) await client.query("UPDATE queue_entries SET status = 'waiting', started_at = NULL, paused_ms = 0 WHERE id = $1", [seated.id]);
      if (finished) {
        if (finished.status !== finished.action || !same(finished.finished_at)) throw tooLate;
        const back = finished.started_at ? "in_chair" : "waiting";
        // Someone else sat down since, or this customer already joined another line.
        const taken = await client.query(
          `SELECT 1 FROM queue_entries WHERE (barber_id = $1 AND status = 'in_chair' AND $2 = 'in_chair')
              OR (user_id = $3 AND status IN ('waiting', 'in_chair'))`,
          [barber.id, back, finished.user_id],
        );
        if (taken.rowCount) throw tooLate;
        await client.query("UPDATE queue_entries SET status = $2, finished_at = NULL WHERE id = $1", [finished.id, back]);
      }
      // Whoever that tap asked "are you coming?" is further back again.
      await client.query("UPDATE queue_entries SET confirm_requested_at = NULL WHERE barber_id = $1 AND confirm_requested_at = $2 AND confirmed_at IS NULL", [barber.id, new Date(at)]);
      await recordEvent(client, { entryId: (finished ?? seated).id, barberId: barber.id, actor: "owner", actorUserId: req.user.id, action: "undone", at: now });
      return barber.id;
    });
    await notifyLine(barberId);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/*
 * POST /api/queue/break  { barberId, minutes? }   minutes: when he'll be back, if he knows
 * POST /api/queue/resume { barberId }
 * Stops the clock, even in the middle of a haircut, and tells customers.
 */
router.post("/queue/break", owner, async (req, res, next) => {
  try {
    const now = Date.now();
    const minutes = req.body.minutes ?? null;
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 5 || minutes > 180)) throw new ApiError(400, "A break is 5 to 180 minutes.");
    await withTransaction(async (client) => {
      const barber = await lockOwnBarber(client, req.user, req.body.barberId);
      // Tapping again only changes when he's back; the clock stopped at the first tap.
      await client.query("UPDATE barbers SET break_started_at = COALESCE(break_started_at, $2), break_until = $3 WHERE id = $1", [barber.id, new Date(now), minutes === null ? null : new Date(now + minutes * 60 * 1000)]);
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post("/queue/resume", owner, async (req, res, next) => {
  try {
    await withTransaction(async (client) => {
      const barber = await lockOwnBarber(client, req.user, req.body.barberId);
      await endBreak(client, barber.id, Date.now());
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/*
 * POST /api/queue/postpone  { entryId }
 * They're late: let the next person go first instead of removing them. Someone
 * already called to the chair goes back to first in line and the next sits down.
 */
router.post("/queue/postpone", owner, async (req, res, next) => {
  try {
    const now = Date.now();
    const id = requireId(req.body.entryId, "Ticket number");
    const found = await pool.query("SELECT barber_id FROM queue_entries WHERE id = $1", [id]);
    const result = await withTransaction(async (client) => {
      const barber = await lockOwnBarber(client, req.user, found.rows[0]?.barber_id ?? 0);
      await applyConfirmationRules(client, barber.id, now);
      const line = await barberQueue(client, barber.id, now);
      const at = line.findIndex((e) => e.id === id);
      const entry = line[at];
      if (!entry) throw new ApiError(409, "The queue just changed. Check it and tap again.");
      const inChair = entry.status === "in_chair";
      const behind = line.slice(at + 1).find((e) => e.status === "waiting" && (inChair || e.type === entry.type));
      if (!behind) throw new ApiError(409, "There's nobody behind them to go first.");
      // They'll need telling again when it's really their turn.
      if (inChair) {
        // Ahead of everyone of their kind, whatever time they joined.
        const first = line.find((e) => e.status === "waiting" && e.type === entry.type && e.id !== behind.id);
        const joined = first ? Math.min(entry.joinedAt, first.joinedAt - 1) : entry.joinedAt;
        await client.query("UPDATE queue_entries SET status = 'waiting', started_at = NULL, paused_ms = 0, joined_at = $2, contacted = '[]' WHERE id = $1", [id, new Date(joined)]);
        await seat(client, req.user, barber.id, behind.id, now);
      } else {
        const later = Math.max(behind.joinedAt, entry.joinedAt + 1);
        await client.query("UPDATE queue_entries SET joined_at = $2, contacted = '[]' WHERE id = $1", [id, new Date(later)]);
        await client.query("UPDATE queue_entries SET joined_at = $2 WHERE id = $1", [behind.id, new Date(entry.joinedAt)]);
      }
      await recordEvent(client, { entryId: id, barberId: barber.id, actor: "owner", actorUserId: req.user.id, action: "postponed", at: now });
      await applyConfirmationRules(client, barber.id, now);
      return { id, seatedId: inChair ? behind.id : null, barberId: barber.id };
    });
    await notifyLine(result.barberId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

/*
 * POST /api/queue/contacted  { entryId, kind }
 * The barber opened WhatsApp or the dialer for this customer. We can't see
 * whether he pressed Send, so this only marks that he went to do it.
 */
const CONTACT = { near: "messaged", turn: "messaged", later: "messaged", call: "called" };
router.post("/queue/contacted", owner, async (req, res, next) => {
  try {
    const id = requireId(req.body.entryId, "Ticket number");
    const { kind } = req.body;
    if (!Object.hasOwn(CONTACT, kind ?? "")) throw new ApiError(400, "Unknown kind of message.");
    await withTransaction(async (client) => {
      const { rows } = await client.query(
        `UPDATE queue_entries
            SET contacted = CASE WHEN $3 IN (SELECT value FROM json_each(contacted)) THEN contacted ELSE json_insert(contacted, '$[#]', $3) END
          WHERE id = $1 AND barber_id IN (SELECT id FROM barbers WHERE shop_id = $2) AND phone IS NOT NULL AND status IN ('waiting', 'in_chair')
          RETURNING barber_id`,
        [id, req.user.shop_id, kind],
      );
      if (!rows[0]) throw new ApiError(404, `No ticket #${id} in your shop.`);
      await recordEvent(client, { entryId: id, barberId: rows[0].barber_id, actor: "owner", actorUserId: req.user.id, action: CONTACT[kind], details: { kind }, at: Date.now() });
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/*
 * POST /api/queue/walk-in  { barberId, serviceId?, name? }
 * Someone came in off the street. Nothing is required: with no service, the
 * barber's first one is used for the time. If nobody is in the chair or
 * waiting, they sit down straight away.
 */
router.post("/queue/walk-in", owner, async (req, res, next) => {
  try {
    const now = Date.now();
    const name = String(req.body.name ?? "").trim();
    const nameError = name && validateName(name);
    if (nameError) throw new ApiError(400, nameError, { name: nameError });
    const result = await withTransaction(async (client) => {
      const barber = await lockOwnBarber(client, req.user, req.body.barberId);
      const { rows: services } = await client.query("SELECT id FROM services WHERE barber_id = $1 AND active ORDER BY id", [barber.id]);
      const serviceId = req.body.serviceId ? requireId(req.body.serviceId, "Service id") : services[0]?.id;
      if (!services.some((s) => s.id === serviceId)) throw new ApiError(400, "Choose a service from the list.");
      await applyConfirmationRules(client, barber.id, now);
      const queue = await barberQueue(client, barber.id, now);
      const { rows } = await client.query(
        `INSERT INTO queue_entries (barber_id, service_id, customer_name, type, joined_at, confirmed_at, source)
         VALUES ($1, $2, $3, 'walk_in', $4, $4, 'barber') RETURNING id`,
        [barber.id, serviceId, name, new Date(now)],
      );
      const id = rows[0].id;
      await recordEvent(client, { entryId: id, barberId: barber.id, actor: "owner", actorUserId: req.user.id, action: "joined", details: { type: "walk_in", source: "barber" }, at: now });
      const straightIn = !queue.length && !barber.break_started_at; // on a break, they wait
      if (straightIn) await seat(client, req.user, barber.id, id, now);
      return { id, status: straightIn ? "in_chair" : "waiting", at: now };
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
