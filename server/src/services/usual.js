/*
 * "The usual": what to offer a returning customer. After one finished visit
 * it's their last one; after three with the same barber and service it's
 * their usual. Only visits made with this account or on this phone count, so
 * typing someone's number never shows where they go.
 */
import { shopState } from "../../../shared/hours.js";
import { barberSummaries } from "./views.js";

export const USUAL_AFTER = 3;

export async function usualFor(db, userId, now) {
  const { rows } = await db.query(
    `SELECT e.barber_id, e.service_id, s.name, s.name_ar, s.price, COUNT(*) AS visits
       FROM queue_entries e JOIN services s ON s.id = e.service_id JOIN barbers b ON b.id = e.barber_id
      WHERE e.user_id = $1 AND e.status = 'served' AND s.active AND b.active
      GROUP BY e.barber_id, e.service_id, s.name, s.name_ar, s.price
      ORDER BY (COUNT(*) >= $2) DESC, CASE WHEN COUNT(*) >= $2 THEN COUNT(*) END DESC NULLS LAST, MAX(e.finished_at) DESC
      LIMIT 1`,
    [userId, USUAL_AFTER],
  );
  const pick = rows[0];
  if (!pick) return null;
  const [found] = await barberSummaries(db, { barberIds: [pick.barber_id] }, now);
  return {
    isUsual: pick.visits >= USUAL_AFTER,
    visits: pick.visits,
    service: { id: pick.service_id, name: pick.name, nameAr: pick.name_ar, price: pick.price },
    barber: found.summary,
    open: shopState(found.summary.shop, now).open,
  };
}
