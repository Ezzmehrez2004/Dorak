// Public browsing for logged-in users: shops, barbers with live waits, one barber's profile.
import { Router } from "express";
import { pool, shared } from "../db.js";
import { ApiError, requireId } from "../errors.js";
import { sweep } from "../services/rules.js";
import { barberSummaries, publicQueueEntry } from "../services/views.js";

const router = Router();

const reviewView = (r) => ({
  id: r.id,
  queueEntryId: r.queue_entry_id,
  barberId: r.barber_id,
  customerName: r.customer_name,
  rating: r.rating,
  comment: r.comment,
  createdAt: new Date(r.created_at).getTime(),
});

// GET /api/shops
router.get("/shops", async (req, res, next) => {
  try {
    const { rows } = await pool.query(`SELECT id, name, area, address, name_ar AS "nameAr", area_ar AS "areaAr",
              address_ar AS "addressAr", opens_min AS "opensMin", closes_min AS "closesMin", days_off AS "daysOff" FROM shops ORDER BY id`);
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// GET /api/barbers?shopId= : every barber with rating, price and live wait.
router.get("/barbers", async (req, res, next) => {
  try {
    const shopId = req.query.shopId ? requireId(req.query.shopId, "Shop id") : null;
    res.json(
      await shared(`barbers:${shopId}`, 20, async () => {
        const now = Date.now();
        await sweep(null, now);
        return (await barberSummaries(pool, { shopId }, now)).map((b) => b.summary);
      }),
    );
  } catch (err) {
    next(err);
  }
});

// GET /api/barber?id= : profile, services, reviews and the public queue.
router.get("/barber", async (req, res, next) => {
  try {
    const id = requireId(req.query.id, "Barber id");
    const now = Date.now();
    await sweep([id], now);
    const [found] = await barberSummaries(pool, { barberIds: [id] }, now);
    if (!found) throw new ApiError(404, `No barber with id ${id}.`);
    const [services, reviews] = await Promise.all([
      pool.query("SELECT id, barber_id AS \"barberId\", name, name_ar AS \"nameAr\", duration, price FROM services WHERE barber_id = $1 AND active ORDER BY id", [id]),
      pool.query("SELECT * FROM reviews WHERE barber_id = $1 ORDER BY created_at DESC LIMIT 50", [id]),
    ]);
    res.json({
      ...found.summary,
      services: services.rows,
      reviews: reviews.rows.map(reviewView),
      queue: found.queue.map(publicQueueEntry),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/photos/:id : a barber's work. A photo never changes, so browsers may keep it.
router.get("/photos/:id", async (req, res, next) => {
  try {
    const { rows } = await pool.query("SELECT mime, data FROM barber_photos WHERE id = $1", [requireId(req.params.id, "Photo id")]);
    if (!rows[0]) throw new ApiError(404, "No such photo.");
    res.set({ "Cache-Control": "public, max-age=31536000, immutable", "Content-Type": rows[0].mime, "Cross-Origin-Resource-Policy": "same-site" }).send(rows[0].data);
  } catch (err) {
    next(err);
  }
});

export { reviewView };
export default router;
