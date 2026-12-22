/*
 * The owner's numbers, for the shop and for each barber. Counted from the
 * queue itself, so they are only as true as the barbers' taps on Next.
 * Money is left out on purpose.
 */
import { cairoNow } from "../../../shared/hours.js";
import { pool } from "../db.js";

const MIN = 60 * 1000;
const average = (list) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null);

function summarize(rows) {
  const served = rows.filter((r) => r.status === "served");
  const hours = Array(24).fill(0);
  const days = Array(7).fill(0);
  for (const r of rows) {
    hours[r.hour] += 1;
    days[r.dow] += 1;
  }
  // Closed by the system at night: we know they were served, not how long it took.
  const cuts = served.filter((r) => !r.auto && r.started_at && r.finished_at).map((r) => ({ took: (r.finished_at - r.started_at - r.paused_ms) / MIN, usual: r.duration })).filter((c) => c.took >= 3 && c.took <= 180);
  // Only people who joined themselves: the shop often adds a walk-in as he sits down.
  const waits = rows.filter((r) => r.started_at && r.source !== "barber").map((r) => (r.started_at - r.came) / MIN).filter((m) => m >= 0 && m <= 360);
  return {
    joined: rows.length,
    served: served.length,
    bySource: { web: 0, qr: 0, barber: 0, ...Object.fromEntries(["web", "qr", "barber"].map((s) => [s, served.filter((r) => r.source === s).length])) },
    left: rows.filter((r) => r.status === "cancelled" && !r.auto).length,
    noShow: rows.filter((r) => r.status === "no_show").length,
    waitMinutes: average(waits),
    cutMinutes: average(cuts.map((c) => c.took)),
    listedMinutes: average(cuts.map((c) => c.usual)),
    hours,
    days,
  };
}

export async function shopStats(shopId, days) {
  const since = Date.now() - days * 24 * 60 * MIN;
  const before = since - days * 24 * 60 * MIN;
  const { rows: barbers } = await pool.query("SELECT id, name, name_ar, active FROM barbers WHERE shop_id = $1 ORDER BY id", [shopId]);
  const { rows } = await pool.query(
    `SELECT q.*, q.came >= $2 AS current
       FROM (SELECT e.barber_id, e.status, e.source, e.started_at, e.finished_at, e.paused_ms, s.duration,
                    -- joined_at moves when someone is pushed back; the log keeps the real time.
                    COALESCE((SELECT MIN(ev.created_at) FROM queue_events ev WHERE ev.entry_id = e.id AND ev.action = 'joined'), e.joined_at) AS came,
                    EXISTS (SELECT 1 FROM queue_events ev WHERE ev.entry_id = e.id AND ev.details->>'reason' = 'day_end') AS auto
               FROM queue_entries e JOIN barbers b ON b.id = e.barber_id JOIN services s ON s.id = e.service_id
              WHERE b.shop_id = $1 AND e.joined_at >= $3 - 86400000) q -- a push back moves joined_at a little
      WHERE q.came >= $3`,
    [shopId, since, before],
  );
  // Clocks change on the hour, so one look per hour is enough.
  const seen = new Map();
  for (const r of rows) {
    const hour = Math.floor(r.came / (60 * MIN));
    if (!seen.has(hour)) seen.set(hour, cairoNow(hour * 60 * MIN));
    const { day, minute } = seen.get(hour);
    r.dow = day;
    r.hour = Math.floor(minute / 60);
  }
  const current = rows.filter((r) => r.current);
  const { rows: people } = await pool.query(
    `SELECT COUNT(*) AS known, COUNT(*) FILTER (WHERE visits > 1) AS came_back
       FROM (SELECT e.phone, COUNT(*) AS visits, MAX(e.finished_at) AS last
               FROM queue_entries e JOIN barbers b ON b.id = e.barber_id
              WHERE b.shop_id = $1 AND e.status = 'served' AND e.phone IS NOT NULL GROUP BY e.phone) p
      WHERE last >= $2`,
    [shopId, since],
  );
  const { rows: shop } = await pool.query("SELECT opens_min FROM shops WHERE id = $1", [shopId]);
  return {
    days,
    opensMin: shop[0].opens_min,
    shop: { ...summarize(current), previousServed: rows.filter((r) => !r.current && r.status === "served").length, known: people[0].known, returning: people[0].came_back },
    barbers: barbers
      .map((b) => ({ id: b.id, name: b.name, nameAr: b.name_ar, active: b.active, ...summarize(current.filter((r) => r.barber_id === b.id)) }))
      .filter((b) => b.active || b.joined),
  };
}
