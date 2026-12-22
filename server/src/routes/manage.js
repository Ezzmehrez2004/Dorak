// The owner's PIN-locked area: hours, barbers, services, photos, numbers, password.
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { validateHours } from "../../../shared/hours.js";
import { validateNewPassword } from "../../../shared/validation.js";
import { config } from "../config.js";
import { pool, withTransaction } from "../db.js";
import { ApiError, requireId } from "../errors.js";
import { requireRole, startSession } from "../middleware/auth.js";
import { areaState, checkPassword, checkPin, closeArea, openArea, requireArea, setPassword, setPin } from "../services/owner.js";
import { lockBarber } from "../services/rules.js";
import { shopStats } from "../services/stats.js";

const router = Router();
router.use(requireRole("owner"));
export const MAX_PHOTOS = 6;

const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.isTest ? 1000 : 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (req, res, next) => next(new ApiError(429, "Too many attempts. Wait a few minutes and try again.")),
});

// Wraps a handler so thrown errors reach the error handler.
const run = (fn) => async (req, res, next) => {
  try {
    res.json((await fn(req, res)) ?? { ok: true });
  } catch (err) {
    next(err);
  }
};

/* ---------- the lock ---------- */
router.get("/state", run((req) => areaState(req)));
router.post("/unlock", run(async (req, res) => openArea(res, req.user.id, await checkPin(req.user.id, req.body.pin))));
router.post("/lock", run((req, res) => void closeArea(res)));
// Setting or forgetting the PIN takes the password, which the barbers don't have.
router.post("/pin", passwordLimiter, run(async (req, res) => {
  await checkPassword(req.user.id, req.body.password);
  openArea(res, req.user.id, await setPin(req.user.id, req.body.pin));
}));

router.use(requireArea);

/* ---------- reading ---------- */
router.get("/stats", run((req) => shopStats(req.user.shop_id, [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30)));

router.get("/shop", run(async (req) => {
  const id = req.user.shop_id;
  const [shop, barbers, services, photos] = await Promise.all([
    pool.query(
      `SELECT id, name, name_ar AS "nameAr", area, area_ar AS "areaAr", address, address_ar AS "addressAr",
              opens_min AS "opensMin", closes_min AS "closesMin", days_off AS "daysOff" FROM shops WHERE id = $1`,
      [id],
    ),
    pool.query('SELECT id, name, name_ar AS "nameAr", specialty, specialty_ar AS "specialtyAr", years FROM barbers WHERE shop_id = $1 AND active ORDER BY id', [id]),
    pool.query(
      `SELECT s.id, s.barber_id AS "barberId", s.name, s.name_ar AS "nameAr", s.duration, s.price
         FROM services s JOIN barbers b ON b.id = s.barber_id WHERE b.shop_id = $1 AND b.active AND s.active ORDER BY s.id`,
      [id],
    ),
    pool.query("SELECT p.id, p.barber_id FROM barber_photos p JOIN barbers b ON b.id = p.barber_id WHERE b.shop_id = $1 ORDER BY p.id", [id]),
  ]);
  return {
    shop: shop.rows[0],
    maxPhotos: MAX_PHOTOS,
    barbers: barbers.rows.map((b) => ({
      ...b,
      services: services.rows.filter((s) => s.barberId === b.id),
      photos: photos.rows.filter((p) => p.barber_id === b.id).map((p) => p.id),
    })),
  };
}));

/* ---------- checking what was typed ---------- */
function text(value, max, field, { optional = false } = {}) {
  const s = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!s && optional) return null;
  if (!s) throw new ApiError(400, "This can't be empty.", { [field]: "This can't be empty." });
  if (s.length > max) throw new ApiError(400, "This is too long.", { [field]: "This is too long." });
  return s;
}
function whole(value, min, max, field, message) {
  const n = Number(value);
  if (value === "" || value === null || !Number.isInteger(n) || n < min || n > max) throw new ApiError(400, message, { [field]: message });
  return n;
}
// The Arabic name is the main one; English falls back to it.
const names = (body, max) => {
  const ar = text(body.nameAr, max, "nameAr");
  return { ar, en: text(body.name, max, "name", { optional: true }) || ar };
};
async function ownBarber(client, req, value) {
  const barber = await lockBarber(client, requireId(value, "Barber id"));
  if (!barber || !barber.active || barber.shop_id !== req.user.shop_id) throw new ApiError(404, "No such barber in your shop.");
  return barber;
}

/* ---------- changing ---------- */
router.post("/hours", run(async (req) => {
  const { opensMin, closesMin, daysOff } = req.body;
  const problem = validateHours({ opensMin, closesMin, daysOff });
  if (problem) throw new ApiError(400, problem);
  await pool.query("UPDATE shops SET opens_min = $2, closes_min = $3, days_off = $4 WHERE id = $1", [req.user.shop_id, opensMin, closesMin, daysOff]);
}));

router.post("/address", run(async (req) => {
  const ar = text(req.body.addressAr, 160, "addressAr");
  const en = text(req.body.address, 160, "address", { optional: true }) || ar;
  await pool.query("UPDATE shops SET address_ar = $2, address = $3 WHERE id = $1", [req.user.shop_id, ar, en]);
}));

// { id?, nameAr, name?, specialtyAr, specialty?, years } : no id adds a barber, with the services of the shop's first one.
router.post("/barber", run(async (req) => {
  const n = names(req.body, 60);
  const specialtyAr = text(req.body.specialtyAr, 60, "specialtyAr");
  const values = [n.en, n.ar, text(req.body.specialty, 60, "specialty", { optional: true }) || specialtyAr, specialtyAr, whole(req.body.years, 0, 70, "years", "Write the years as a number.")];
  return withTransaction(async (client) => {
    if (req.body.id) {
      const barber = await ownBarber(client, req, req.body.id);
      await client.query("UPDATE barbers SET name = $2, name_ar = $3, specialty = $4, specialty_ar = $5, years = $6 WHERE id = $1", [barber.id, ...values]);
      return { id: barber.id };
    }
    await client.query("SELECT 1 FROM shops WHERE id = $1 FOR UPDATE", [req.user.shop_id]);
    const { rows: team } = await client.query("SELECT id FROM barbers WHERE shop_id = $1 AND active ORDER BY id", [req.user.shop_id]);
    if (team.length >= 20) throw new ApiError(409, "That's the most barbers a shop can have.");
    const { rows } = await client.query("INSERT INTO barbers (shop_id, name, name_ar, specialty, specialty_ar, years) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id", [req.user.shop_id, ...values]);
    const copied = team[0]
      ? await client.query("INSERT INTO services (barber_id, name, name_ar, duration, price) SELECT $1, name, name_ar, duration, price FROM services WHERE barber_id = $2 AND active ORDER BY id", [rows[0].id, team[0].id])
      : { rowCount: 0 };
    if (!copied.rowCount) await client.query("INSERT INTO services (barber_id, name, name_ar, duration, price) VALUES ($1, 'Haircut', 'قص شعر', 25, 100)", [rows[0].id]);
    return { id: rows[0].id };
  });
}));

router.post("/barber/remove", run((req) => withTransaction(async (client) => {
  await client.query("SELECT 1 FROM shops WHERE id = $1 FOR UPDATE", [req.user.shop_id]);
  const barber = await ownBarber(client, req, req.body.id);
  const busy = await client.query("SELECT 1 FROM queue_entries WHERE barber_id = $1 AND status IN ('waiting', 'in_chair')", [barber.id]);
  if (busy.rowCount) throw new ApiError(409, "This barber still has people in line. Finish them first.");
  const others = await client.query("SELECT 1 FROM barbers WHERE shop_id = $1 AND active AND id <> $2", [req.user.shop_id, barber.id]);
  if (!others.rowCount) throw new ApiError(409, "The shop needs at least one barber.");
  await client.query("UPDATE barbers SET active = FALSE, break_started_at = NULL, break_until = NULL WHERE id = $1", [barber.id]);
  await client.query("DELETE FROM barber_photos WHERE barber_id = $1", [barber.id]);
})));

// { id?, barberId, nameAr, name?, duration, price }
router.post("/service", run(async (req) => {
  const n = names(req.body, 60);
  const duration = whole(req.body.duration, 5, 240, "duration", "Write the minutes as a number from 5 to 240.");
  const price = whole(req.body.price, 0, 100000, "price", "Write the price as a number.");
  return withTransaction(async (client) => {
    const barber = await ownBarber(client, req, req.body.barberId);
    const id = req.body.id ? requireId(req.body.id, "Service id") : null;
    const { rows: all } = await client.query("SELECT id, name, active FROM services WHERE barber_id = $1", [barber.id]);
    if (id && !all.some((s) => s.id === id && s.active)) throw new ApiError(404, "No such service.");
    const same = all.find((s) => s.name === n.en && s.id !== id);
    if (same?.active) throw new ApiError(409, "This barber already has a service with that name.", { nameAr: "This barber already has a service with that name." });
    // A removed one with the same name keeps its history under another name.
    if (same) await client.query("UPDATE services SET name = LEFT(name, 40) || ' #' || id WHERE id = $1", [same.id]);
    if (id) {
      await client.query("UPDATE services SET name = $2, name_ar = $3, duration = $4, price = $5 WHERE id = $1", [id, n.en, n.ar, duration, price]);
      return { id };
    }
    if (all.filter((s) => s.active).length >= 20) throw new ApiError(409, "That's the most services a barber can have.");
    const { rows } = await client.query("INSERT INTO services (barber_id, name, name_ar, duration, price) VALUES ($1, $2, $3, $4, $5) RETURNING id", [barber.id, n.en, n.ar, duration, price]);
    return { id: rows[0].id };
  });
}));

router.post("/service/remove", run((req) => withTransaction(async (client) => {
  const barber = await ownBarber(client, req, req.body.barberId);
  const id = requireId(req.body.id, "Service id");
  const { rows } = await client.query("SELECT id FROM services WHERE barber_id = $1 AND active", [barber.id]);
  if (!rows.some((s) => s.id === id)) throw new ApiError(404, "No such service.");
  if (rows.length === 1) throw new ApiError(409, "A barber needs at least one service.");
  await client.query("UPDATE services SET active = FALSE WHERE id = $1", [id]);
})));

// What the bytes really are, whatever the browser called them.
function imageType(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

// { barberId, data: base64 } : the page has already shrunk it.
router.post("/photo", run(async (req) => {
  const data = Buffer.from(String(req.body.data ?? ""), "base64");
  const mime = imageType(data);
  if (!mime) throw new ApiError(400, "That file isn't a photo we can use.");
  if (data.length > 600 * 1024) throw new ApiError(413, "That photo is too big.");
  return withTransaction(async (client) => {
    const barber = await ownBarber(client, req, req.body.barberId);
    const { rows } = await client.query("SELECT COUNT(*) AS n FROM barber_photos WHERE barber_id = $1", [barber.id]);
    if (rows[0].n >= MAX_PHOTOS) throw new ApiError(409, `Up to ${MAX_PHOTOS} photos for each barber. Remove one first.`);
    const added = await client.query("INSERT INTO barber_photos (barber_id, mime, data) VALUES ($1, $2, $3) RETURNING id", [barber.id, mime, data]);
    return { id: added.rows[0].id };
  });
}));

router.post("/photo/remove", run(async (req) => {
  const { rowCount } = await pool.query("DELETE FROM barber_photos p USING barbers b WHERE p.id = $1 AND b.id = p.barber_id AND b.shop_id = $2", [requireId(req.body.id, "Photo id"), req.user.shop_id]);
  if (!rowCount) throw new ApiError(404, "No such photo.");
}));

// A new password logs out every other phone; this one stays in.
router.post("/password", passwordLimiter, run(async (req, res) => {
  await checkPassword(req.user.id, req.body.password);
  const problem = validateNewPassword(req.body.next);
  if (problem) throw new ApiError(400, problem, { next: problem });
  startSession(res, await setPassword(req.user.id, String(req.body.next)));
}));

export default router;
