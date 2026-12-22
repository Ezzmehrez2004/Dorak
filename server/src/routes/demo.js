/*
 * POST /api/demo/reset : DEMO SITE ONLY. Wipes every table and reloads the
 * demo data from seed.js, so queues look live again before a presentation.
 *
 * It exists only when DEMO_RESET_TOKEN is set (32+ characters). The caller
 * must send that token in the X-Demo-Reset-Token header; it is compared in
 * constant time and the route is rate limited. Without the variable the
 * route answers 404 like any unknown path. It deletes real sign-ups too,
 * so never set the variable on a site with real customers.
 */
import crypto from "node:crypto";
import { Router } from "express";
import { wipe } from "../../db/schema.js";
import { seed } from "../../db/seed.js";
import { config } from "../config.js";
import { withTransaction } from "../db.js";
import { ApiError } from "../errors.js";
import { log } from "../logger.js";
import { limitTries } from "../middleware/limit.js";

const router = Router();

const tokenMatches = (given) => {
  const a = crypto.createHash("sha256").update(String(given ?? "")).digest();
  const b = crypto.createHash("sha256").update(config.demoResetToken).digest();
  return crypto.timingSafeEqual(a, b);
};

router.post(
  "/reset",
  (req, res, next) => (config.demoResetToken ? next() : next(new ApiError(404, `Unknown endpoint ${req.method} ${req.originalUrl}`))),
  limitTries("demo-reset", 5, 15),
  async (req, res, next) => {
    try {
      if (!tokenMatches(req.get("X-Demo-Reset-Token"))) throw new ApiError(403, "Wrong or missing reset token.");
      await withTransaction(async (client) => {
        await wipe(client);
        await seed(client);
      });
      log.warn("Demo data reset", { reqId: req.id });
      res.json({ ok: true, message: "Demo data reloaded. Everyone has been logged out of their old tickets." });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
