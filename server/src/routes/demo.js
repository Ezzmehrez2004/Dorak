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
import fs from "node:fs/promises";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { seed } from "../../db/seed.js";
import { config } from "../config.js";
import { withTransaction } from "../db.js";
import { ApiError } from "../errors.js";
import { log } from "../logger.js";

const router = Router();

const tokenMatches = (given) => {
  const a = crypto.createHash("sha256").update(String(given ?? "")).digest();
  const b = crypto.createHash("sha256").update(config.demoResetToken).digest();
  return crypto.timingSafeEqual(a, b);
};

router.post(
  "/reset",
  (req, res, next) => (config.demoResetToken ? next() : next(new ApiError(404, `Unknown endpoint ${req.method} ${req.originalUrl}`))),
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: config.isTest ? 1000 : 5,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (req, res, next) => next(new ApiError(429, "Too many attempts. Wait a few minutes and try again.")),
  }),
  async (req, res, next) => {
    try {
      if (!tokenMatches(req.get("X-Demo-Reset-Token"))) throw new ApiError(403, "Wrong or missing reset token.");
      await withTransaction(async (client) => {
        await client.query(
          `TRUNCATE queue_events, reviews, queue_entries, services, barbers, phone_verifications, users, shops
           RESTART IDENTITY CASCADE`,
        );
        await seed(client);
        await client.query(await fs.readFile(new URL("../../../netlify/database/migrations/20261222120100_arabic_demo_names.sql", import.meta.url), "utf8"));
        // seed.js uses passwords anyone can read; never bring those back online.
        if (config.isProduction) await client.query(await fs.readFile(new URL("../../../netlify/database/migrations/20261222210100_private_passwords.sql", import.meta.url), "utf8"));
      });
      log.warn("Demo data reset", { reqId: req.id });
      res.json({ ok: true, message: "Demo data reloaded. Everyone has been logged out of their old tickets." });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
