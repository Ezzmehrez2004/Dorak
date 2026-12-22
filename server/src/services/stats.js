/*
 * The owner's numbers, for the shop and for each barber. Counted from the
 * queue itself, so they are only as true as the barbers' taps on Next.
 * Money is left out on purpose.
 */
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
  const { rows: barbers } = await pool.query("SELECT id, name, name_ar, active FROM barbers WHERE shop_id = $1 ORDER BY id", [shopId]);
  const { rows } = await pool.query(
    `SELECT q.*, EXTRACT(HOUR FROM q.came AT TIME ZONE 'Africa/Cairo')::int AS hour,
            EXTRACT(DOW FROM q.came AT TIME ZONE 'Africa/Cairo')::int AS dow,
            q.came >= now() - make_interval(days => $2) AS current
       FROM (SELECT e.barber_id, e.status, e.source, e.started_at, e.finished_at, e.paused_ms, s.duration,
                    -- joined_at moves when someone is pushed back; the log keeps the real time.
                    COALESCE((SELECT MIN(ev.created_at) FROM queue_events ev WHERE ev.entry_id = e.id AND ev.action = 'joined'), e.joined_at) AS came,
                    EXISTS (SELECT 1 FROM queue_events ev WHERE ev.entry_id = e.id AND ev.details->>'reason' = 'day_end') AS auto
               FROM queue_entries e JOIN barbers b ON b.id = e.barber_id JOIN services s ON s.id = e.service_id
              WHERE b.shop_id = $1) q
      WHERE q.came >= now() - make_interval(days => $2 * 2)`,
    [shopId, days],
  );
  const current = rows.filter((r) => r.current);
  const { rows: people } = await pool.query(
    `SELECT COUNT(*) AS known, COUNT(*) FILTER (WHERE visits > 1) AS returning
       FROM (SELECT e.phone, COUNT(*) AS visits, MAX(e.finished_at) AS last
               FROM queue_entries e JOIN barbers b ON b.id = e.barber_id
              WHERE b.shop_id = $1 AND e.status = 'served' AND e.phone IS NOT NULL GROUP BY e.phone) p
      WHERE last >= now() - make_interval(days => $2)`,
    [shopId, days],
  );
  const { rows: shop } = await pool.query("SELECT opens_min FROM shops WHERE id = $1", [shopId]);
  return {
    days,
    opensMin: shop[0].opens_min,
    shop: { ...summarize(current), previousServed: rows.filter((r) => !r.current && r.status === "served").length, known: people[0].known, returning: people[0].returning },
    barbers: barbers
      .map((b) => ({ id: b.id, name: b.name, nameAr: b.name_ar, active: b.active, ...summarize(current.filter((r) => r.barber_id === b.id)) }))
      .filter((b) => b.active || b.joined),
  };
}
