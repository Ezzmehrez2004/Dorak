/*
 * Builds the JSON the React pages expect. The shapes match the
 * Milestone 1 mock API exactly, so the pages did not need to change.
 */
import { FEATURES, RULES } from "../../../shared/rules.js";
import { shopState } from "../../../shared/hours.js";
import { breakLeft, chairOverdue, priorityFee, remainingMinutes, waitForNewcomer, waitingPriorityCount } from "../../../shared/queue.js";
import { activeEntriesByBarber, ENTRY_COLUMNS, rankQueue, toEntry } from "./queueData.js";

const MIN = 60 * 1000;
const ms = (value) => (value ? new Date(value).getTime() : null);

function shopView(row, now) {
  const hours = { opensMin: row.shop_opens, closesMin: row.shop_closes, daysOff: row.shop_days_off };
  return { ...hours, ...shopState(hours, now), id: row.shop_id, name: row.shop_name, area: row.shop_area, address: row.shop_address,
    nameAr: row.shop_name_ar, areaAr: row.shop_area_ar, addressAr: row.shop_address_ar };
}

// A running break, as customers see it: back at `until`, or not said.
const breakView = (row) => (row.break_started_at ? { since: ms(row.break_started_at), until: ms(row.break_until) } : null);

// Barbers with their shop, rating and lowest price.
export async function loadBarbers(db, { barberIds = null, shopId = null } = {}) {
  const { rows } = await db.query(
    `SELECT b.id, b.shop_id, b.name, b.specialty, b.years, b.name_ar, b.specialty_ar, b.break_started_at, b.break_until,
            (SELECT json_group_array(p.id) FROM (SELECT id FROM barber_photos WHERE barber_id = b.id ORDER BY id) p) AS photos,
            sh.name AS shop_name, sh.area AS shop_area, sh.address AS shop_address,
            sh.name_ar AS shop_name_ar, sh.area_ar AS shop_area_ar, sh.address_ar AS shop_address_ar,
            sh.opens_min AS shop_opens, sh.closes_min AS shop_closes, sh.days_off AS shop_days_off,
            (SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.barber_id = b.id) AS rating,
            (SELECT COUNT(*) FROM reviews r WHERE r.barber_id = b.id) AS review_count,
            (SELECT MIN(price) FROM services sv WHERE sv.barber_id = b.id AND sv.active) AS from_price
       FROM barbers b JOIN shops sh ON sh.id = b.shop_id
      WHERE b.active AND ($1 IS NULL OR b.id IN (SELECT value FROM json_each($1)))
        AND ($2 IS NULL OR b.shop_id = $2)
      ORDER BY b.id`,
    [barberIds, shopId],
  );
  return rows;
}

export function barberSummary(row, queue, now) {
  const pause = queue.length ? 0 : breakLeft({ breakStartedAt: ms(row.break_started_at), breakUntil: ms(row.break_until) }, now);
  const walkInWait = waitForNewcomer(queue, "walk_in", now) + pause;
  const priorityWaiting = waitingPriorityCount(queue);
  return {
    id: row.id,
    shopId: row.shop_id,
    name: row.name,
    specialty: row.specialty,
    years: row.years,
    nameAr: row.name_ar,
    specialtyAr: row.specialty_ar,
    chairBusy: queue.some((e) => e.status === "in_chair"),
    // The barber probably forgot to press Next, so the wait can't be trusted.
    stale: queue.some((e) => chairOverdue(e, now)),
    shop: shopView(row, now),
    onBreak: breakView(row),
    photos: row.photos,
    rating: row.rating === null ? null : Number(row.rating),
    reviewCount: row.review_count,
    queueLength: queue.length,
    waitMinutes: walkInWait,
    priorityWaitMinutes: waitForNewcomer(queue, "priority", now),
    priorityFee: priorityFee(walkInWait),
    priorityWaiting,
    priorityLimit: RULES.maxPriorityWaiting,
    priorityFull: priorityWaiting >= RULES.maxPriorityWaiting,
    fromPrice: row.from_price,
  };
}

// Summaries with live queues for many barbers in two queries.
export async function barberSummaries(db, filter, now) {
  const rows = await loadBarbers(db, filter);
  const byBarber = await activeEntriesByBarber(db, rows.map((r) => r.id));
  return rows.map((row) => {
    const queue = rankQueue(byBarber.get(row.id), now);
    return { row, queue, summary: barberSummary(row, queue, now) };
  });
}

export function confirmState(entry, now) {
  if (entry.status !== "waiting") return null;
  if (entry.confirmedAt) return { state: "confirmed" };
  if (entry.confirmRequestedAt && !FEATURES.autoMoveBack) return { state: "asked" };
  if (entry.confirmRequestedAt) {
    const deadline = entry.confirmRequestedAt + RULES.confirmWindowMinutes * MIN;
    return { state: "asked", deadline, minutesLeft: Math.max(0, Math.ceil((deadline - now) / MIN)) };
  }
  return { state: "not_yet" };
}

// What anyone may see about a queue entry: never who it is.
export function publicQueueEntry(e) {
  return {
    id: e.id,
    serviceName: e.serviceName,
    serviceNameAr: e.serviceNameAr,
    type: e.type,
    status: e.status,
    position: e.position,
    waitMinutes: e.waitMinutes,
  };
}

const EVENT_TEXT = {
  joined: (d) => `Joined as ${d.type === "priority" ? `priority (${d.priorityFee} EGP)` : "walk-in"}`,
  confirm_requested: (d) => `Asked to confirm "on my way" (${d.windowMinutes ?? RULES.confirmWindowMinutes} min to answer)`,
  confirmed: () => "Confirmed they are on the way",
  moved_back: (d) => `Moved to the back: no confirmation in time (${d.movesLeft} more means no-show)`,
  auto_no_show: () => "Marked no-show automatically: missed the confirmation twice",
  left: () => "Left the queue (no strike)",
  seated: () => "Seated in the chair",
  served: () => "Marked as served",
  postponed: () => "Moved down one place by the shop",
  messaged: () => "Messaged on WhatsApp",
  called: () => "Called by phone",
  no_show: () => "Marked as no-show by the shop",
  undone: () => "Put back: the shop undid its last tap",
};

export function eventView(row) {
  const describe = EVENT_TEXT[row.action];
  return {
    id: row.id,
    entryId: row.entry_id,
    action: row.action,
    actor: row.actor,
    details: row.details || {},
    text: describe ? describe(row.details || {}) : row.action,
    at: ms(row.created_at),
    ...(row.customer_name ? { customerName: row.customer_name } : {}),
    ...(row.barber_name ? { barberName: row.barber_name, barberNameAr: row.barber_name_ar } : {}),
  };
}

// A customer's own ticket, with live position and its event history.
export async function ticketView(db, entryId, now) {
  const { rows } = await db.query(
    `SELECT ${ENTRY_COLUMNS},
            b.name AS barber_name, b.name_ar AS barber_name_ar, sh.id AS shop_id, sh.name AS shop_name, sh.area AS shop_area, sh.address AS shop_address,
            sh.name_ar AS shop_name_ar, sh.area_ar AS shop_area_ar, sh.address_ar AS shop_address_ar,
            sh.opens_min AS shop_opens, sh.closes_min AS shop_closes, sh.days_off AS shop_days_off,
            EXISTS (SELECT 1 FROM reviews r WHERE r.queue_entry_id = e.id) AS has_review,
            (SELECT r.id FROM reviews r WHERE r.queue_entry_id = e.id) AS review_id
       FROM queue_entries e
       JOIN services s ON s.id = e.service_id
       JOIN barbers b ON b.id = e.barber_id
       JOIN barbers br ON br.id = e.barber_id
       JOIN shops sh ON sh.id = b.shop_id
      WHERE e.id = $1`,
    [entryId],
  );
  const row = rows[0];
  const entry = toEntry(row);
  const byBarber = await activeEntriesByBarber(db, [entry.barberId]);
  const line = rankQueue(byBarber.get(entry.barberId), now);
  const inQueue = line.find((e) => e.id === entry.id);
  const events = await db.query("SELECT * FROM queue_events WHERE entry_id = $1 ORDER BY id", [entryId]);

  return {
    id: entry.id,
    customerName: entry.customerName,
    type: entry.type,
    status: entry.status,
    priorityFee: entry.priorityFee,
    serviceName: entry.serviceName,
    serviceNameAr: entry.serviceNameAr,
    duration: entry.duration,
    joinedAt: entry.joinedAt,
    position: inQueue ? inQueue.position : null,
    peopleAhead: inQueue ? inQueue.position - 1 : null,
    waitMinutes: inQueue ? inQueue.waitMinutes : null,
    remainingMinutes: entry.status === "in_chair" ? remainingMinutes(entry, now) : null,
    confirm: confirmState(entry, now),
    movedBack: entry.movedBack,
    barber: { id: entry.barberId, name: row.barber_name, nameAr: row.barber_name_ar },
    shop: shopView(row, now),
    onBreak: breakView(row),
    chairBusy: line.some((e) => e.status === "in_chair"),
    stale: line.some((e) => chairOverdue(e, now)),
    source: entry.source,
    hasReview: row.has_review,
    reviewId: row.review_id,
    history: events.rows.map(eventView),
  };
}
