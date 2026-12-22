// Turning notifications on and off for this phone.
import { Router } from "express";
import { FEATURES } from "../../../shared/rules.js";
import { pool } from "../db.js";
import { ApiError } from "../errors.js";
import { requireRole } from "../middleware/auth.js";
import { isPushEndpoint, vapidKeys, welcome } from "../services/push.js";

const router = Router();
const customer = requireRole("customer");
const MAX_PHONES = 5;
const isKey = (value, max) => typeof value === "string" && value.length <= max && /^[\w-]+={0,2}$/.test(value);

router.use((req, res, next) => (FEATURES.push ? next() : next(new ApiError(404, "Notifications are turned off."))));

// GET /api/push/key: the public half of the server's key, which the browser needs to subscribe.
router.get("/key", async (req, res, next) => {
  try {
    res.json({ publicKey: (await vapidKeys()).publicKey });
  } catch (err) {
    next(err);
  }
});

// POST /api/push/subscribe  { subscription: { endpoint, keys }, lang }
router.post("/subscribe", customer, async (req, res, next) => {
  try {
    const { endpoint, keys } = req.body.subscription || {};
    if (!isPushEndpoint(endpoint) || endpoint.length > 1000 || !isKey(keys?.p256dh, 200) || !isKey(keys?.auth, 100)) {
      throw new ApiError(400, "This browser can't receive notifications.");
    }
    const lang = req.body.lang === "en" ? "en" : "ar";
    const before = await pool.query("SELECT user_id FROM push_subscriptions WHERE endpoint = $1", [endpoint]);
    // One phone belongs to whoever is using it now.
    await pool.query(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, lang) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, lang = EXCLUDED.lang`,
      [req.user.id, endpoint, keys.p256dh, keys.auth, lang],
    );
    await pool.query(
      "DELETE FROM push_subscriptions WHERE user_id = $1 AND id NOT IN (SELECT id FROM push_subscriptions WHERE user_id = $1 ORDER BY id DESC LIMIT $2)",
      [req.user.id, MAX_PHONES],
    );
    if (before.rows[0]?.user_id !== req.user.id) await welcome(req.user.id, endpoint);
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// POST /api/push/unsubscribe  { endpoint }
router.post("/unsubscribe", customer, async (req, res, next) => {
  try {
    await pool.query("DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2", [String(req.body.endpoint ?? ""), req.user.id]);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

export default router;
