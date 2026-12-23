/*
 * Limits how often one address may call something. Counted in the database
 * for anything that checks a secret, so a restart doesn't hand out new tries;
 * in memory for the general limit, which only protects the server.
 *
 * A try is counted before it is checked, so tries sent at the same moment
 * can't share one. When it turns out right, the route calls req.rightTry():
 * a shop's phones share one address, and logging in properly must never lock
 * them out.
 */
import { config } from "../config.js";
import { pool } from "../db.js";
import { ApiError } from "../errors.js";

const TOO_MANY = "Too many attempts. Wait a few minutes and try again.";

export function limitTries(name, max, minutes, { skip = () => false } = {}) {
  const windowMs = minutes * 60 * 1000;
  return async (req, res, next) => {
    try {
      req.rightTry = async () => {};
      if ((config.isTest && !req.get("X-Test-Limits")) || skip(req)) return next();
      const now = Date.now();
      const key = `${name}:${req.ip}`;
      await pool.query("DELETE FROM rate_limits WHERE resets_at <= $1", [now]);
      const { rows } = await pool.query(
        "INSERT INTO rate_limits (key, hits, resets_at) VALUES ($1, 1, $2) ON CONFLICT (key) DO UPDATE SET hits = hits + 1 RETURNING hits, resets_at",
        [key, now + windowMs],
      );
      if (rows[0].hits > max) {
        res.set("Retry-After", String(Math.ceil((rows[0].resets_at - now) / 1000)));
        throw new ApiError(429, TOO_MANY);
      }
      req.rightTry = () => pool.query("UPDATE rate_limits SET hits = hits - 1 WHERE key = $1 AND hits > 0", [key]);
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function limitRequests(max, windowMs) {
  let hits = new Map();
  let resetsAt = 0;
  return (req, res, next) => {
    const now = Date.now();
    if (now >= resetsAt) {
      hits = new Map();
      resetsAt = now + windowMs;
    }
    const n = (hits.get(req.ip) ?? 0) + 1;
    hits.set(req.ip, n);
    if (n <= max || config.isTest) return next();
    res.set("Retry-After", String(Math.ceil((resetsAt - now) / 1000)));
    next(new ApiError(429, "Too many requests. Slow down and try again in a minute."));
  };
}
