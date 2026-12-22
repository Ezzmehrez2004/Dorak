/*
 * Reads queue rows from the database and turns them into the plain objects
 * the shared queue math (shared/queue.js) works with: camelCase fields,
 * timestamps as milliseconds, and the service's duration attached.
 * `db` is the pool or a transaction client.
 */
import { orderQueue, waitAtIndex } from "../../../shared/queue.js";

const ms = (value) => (value ? new Date(value).getTime() : null);

export const ENTRY_COLUMNS = `
  e.id, e.barber_id, e.service_id, e.user_id, e.customer_name, e.phone, e.type, e.status,
  e.priority_fee, e.joined_at, e.started_at, e.finished_at, e.confirm_requested_at,
  e.confirmed_at, e.moved_back, s.duration, s.name AS service_name, s.name_ar AS service_name_ar, e.source, e.contacted, e.lang,
  e.paused_ms, br.break_started_at, br.break_until`;

export function toEntry(row) {
  return {
    id: row.id,
    barberId: row.barber_id,
    serviceId: row.service_id,
    userId: row.user_id,
    customerName: row.customer_name,
    phone: row.phone ? row.phone.trim() : null,
    source: row.source,
    contacted: row.contacted,
    lang: row.lang,
    pausedMs: row.paused_ms,
    breakStartedAt: ms(row.break_started_at),
    breakUntil: ms(row.break_until),
    type: row.type,
    status: row.status,
    priorityFee: row.priority_fee,
    joinedAt: ms(row.joined_at),
    startedAt: ms(row.started_at),
    finishedAt: ms(row.finished_at),
    confirmRequestedAt: ms(row.confirm_requested_at),
    confirmedAt: ms(row.confirmed_at),
    movedBack: row.moved_back,
    duration: row.duration,
    serviceName: row.service_name,
    serviceNameAr: row.service_name_ar,
  };
}

// Active (waiting or in the chair) entries, grouped by barber id.
export async function activeEntriesByBarber(db, barberIds = null) {
  const { rows } = await db.query(
    `SELECT ${ENTRY_COLUMNS}
       FROM queue_entries e JOIN services s ON s.id = e.service_id JOIN barbers br ON br.id = e.barber_id
      WHERE e.status IN ('waiting', 'in_chair')
        AND ($1 IS NULL OR e.barber_id IN (SELECT value FROM json_each($1)))`,
    [barberIds],
  );
  const byBarber = new Map();
  for (const row of rows) {
    const entry = toEntry(row);
    if (!byBarber.has(entry.barberId)) byBarber.set(entry.barberId, []);
    byBarber.get(entry.barberId).push(entry);
  }
  return byBarber;
}

// Ordered queue with each entry's position (1-based) and estimated wait.
export function rankQueue(entries, now) {
  return orderQueue(entries || []).map((e, index, ordered) => ({
    ...e,
    position: index + 1,
    waitMinutes: waitAtIndex(ordered, index, now),
  }));
}

export async function barberQueue(db, barberId, now) {
  const byBarber = await activeEntriesByBarber(db, [barberId]);
  return rankQueue(byBarber.get(barberId), now);
}
