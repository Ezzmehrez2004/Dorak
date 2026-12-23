/*
 * Accounts: two-step customer sign-up with an SMS code, login, logout
 * and "who am I". Owner accounts are created by Dorak (seed data), never
 * through sign-up.
 */
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { manifest } from "../../../shared/manifest.js";
import { VERIFY } from "../../../shared/rules.js";
import { latinDigits, normalizePhone, validateCode, validateLogin, validateRegister } from "../../../shared/validation.js";
import { config } from "../config.js";
import { pool, withTransaction } from "../db.js";
import { ApiError, assertValid, requireId } from "../errors.js";
import { endSession, guestFromHandoff, handoffToken, publicUser, requireUser, startSession } from "../middleware/auth.js";
import { closeArea } from "../services/owner.js";
import { strikeStatus, sweep } from "../services/rules.js";
import { usualFor } from "../services/usual.js";
import { ticketView } from "../services/views.js";

const router = Router();
const MIN = 60 * 1000;
const BCRYPT_ROUNDS = config.isTest ? 4 : 12;
// Compared against when the phone number is unknown, so a wrong number
// takes as long as a wrong password (no account enumeration by timing).
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", BCRYPT_ROUNDS);

// Brute-force protection: per IP address, on the endpoints that check secrets.
// wrongOnly: a shop's phones share one address, and logging in properly must never lock them out.
const limiter = (max, minutes, { wrongOnly = false } = {}) =>
  rateLimit({
    windowMs: minutes * MIN,
    limit: config.isTest ? 1000 : max,
    skipSuccessfulRequests: wrongOnly,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (req, res, next) => next(new ApiError(429, "Too many attempts. Wait a few minutes and try again.")),
  });
const loginLimiter = limiter(10, 15, { wrongOnly: true });
const signupLimiter = limiter(20, 60);

// Verification codes are stored as an HMAC, never in plain text.
const hashCode = (code) => crypto.createHmac("sha256", config.jwtSecret).update(code).digest("hex");

function newCode() {
  return String(crypto.randomInt(0, 10 ** VERIFY.codeLength)).padStart(VERIFY.codeLength, "0");
}

function pendingView(row, code) {
  const phone = row.phone.trim();
  const sentAt = new Date(row.sent_at).getTime();
  return {
    pendingId: row.id,
    phoneMasked: `${phone.slice(0, 3)} •••• ${phone.slice(-4)}`,
    expiresAt: new Date(row.expires_at).getTime(),
    resendAvailableAt: sentAt + VERIFY.resendSeconds * 1000,
    serverNow: Date.now(),
    // DEMO ONLY: no SMS gateway is connected, so the code is shown on screen.
    ...(config.smsMode === "demo" ? { demoCode: code } : {}),
  };
}

function requireSms() {
  if (config.smsMode === "disabled") throw new ApiError(503, "Sign-up is closed: SMS sending isn't set up on this server.");
}

// POST /api/auth/register: step 1, check details and send the code.
router.post("/register", signupLimiter, async (req, res, next) => {
  try {
    requireSms();
    assertValid(validateRegister(req.body));
    const phone = normalizePhone(req.body.phone);
    const exists = await pool.query("SELECT 1 FROM users WHERE phone = $1 AND verified", [phone]);
    if (exists.rowCount) {
      throw new ApiError(409, "An account with this number already exists.", {
        phone: "This number already has an account. Log in instead.",
      });
    }
    const passwordHash = await bcrypt.hash(String(req.body.password), BCRYPT_ROUNDS);
    const code = newCode();
    const now = new Date();
    // One pending sign-up per number: starting again replaces the old one.
    const { rows } = await pool.query(
      `INSERT INTO phone_verifications (name, phone, password_hash, code_hash, attempts, sent_at, expires_at)
       VALUES ($1, $2, $3, $4, 0, $5, $6)
       ON CONFLICT (phone) DO UPDATE
         SET name = EXCLUDED.name, password_hash = EXCLUDED.password_hash, code_hash = EXCLUDED.code_hash,
             attempts = 0, sent_at = EXCLUDED.sent_at, expires_at = EXCLUDED.expires_at
       RETURNING *`,
      [String(req.body.name).trim(), phone, passwordHash, hashCode(code), now, new Date(now.getTime() + VERIFY.expiresMinutes * MIN)],
    );
    res.status(201).json(pendingView(rows[0], code));
  } catch (err) {
    next(err);
  }
});

async function findPending(db, pendingId, lock = false) {
  const id = requireId(pendingId, "Sign-up id");
  const { rows } = await db.query(`SELECT * FROM phone_verifications WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`, [id]);
  if (!rows[0]) throw new ApiError(404, "This sign-up has expired. Start again.");
  return rows[0];
}

// POST /api/auth/resend-code
router.post("/resend-code", signupLimiter, async (req, res, next) => {
  try {
    requireSms();
    const result = await withTransaction(async (client) => {
      const pending = await findPending(client, req.body.pendingId, true);
      const waitSeconds = Math.ceil((new Date(pending.sent_at).getTime() + VERIFY.resendSeconds * 1000 - Date.now()) / 1000);
      if (waitSeconds > 0) throw new ApiError(429, `Wait ${waitSeconds} seconds before asking for a new code.`);
      const code = newCode();
      const now = new Date();
      const { rows } = await client.query(
        `UPDATE phone_verifications SET code_hash = $2, attempts = 0, sent_at = $3, expires_at = $4
          WHERE id = $1 RETURNING *`,
        [pending.id, hashCode(code), now, new Date(now.getTime() + VERIFY.expiresMinutes * MIN)],
      );
      return pendingView(rows[0], code);
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/verify: step 2, check the code and create the account.
router.post("/verify", loginLimiter, async (req, res, next) => {
  try {
    const user = await withTransaction(async (client) => {
      const pending = await findPending(client, req.body.pendingId, true);
      assertValid(validateCode(req.body));
      if (Date.now() > new Date(pending.expires_at).getTime()) {
        throw new ApiError(410, "This code has expired. Send a new one.", { code: 'Code expired. Select "Send a new code".' });
      }
      if (pending.attempts >= VERIFY.maxAttempts) {
        throw new ApiError(429, "Too many wrong codes. Send a new one.", { code: 'Too many tries. Select "Send a new code".' });
      }
      const given = Buffer.from(hashCode(String(req.body.code).trim()));
      if (!crypto.timingSafeEqual(given, Buffer.from(pending.code_hash))) {
        await client.query("UPDATE phone_verifications SET attempts = attempts + 1 WHERE id = $1", [pending.id]);
        const left = VERIFY.maxAttempts - pending.attempts - 1;
        // Commit the attempt count, then report the wrong code.
        return { wrongCode: left };
      }
      const { rows } = await client.query(
        `INSERT INTO users (role, name, phone, password_hash) VALUES ('customer', $1, $2, $3)
         RETURNING id, role, name, phone, shop_id`,
        [pending.name, pending.phone.trim(), pending.password_hash],
      );
      await client.query("DELETE FROM phone_verifications WHERE id = $1", [pending.id]);
      return rows[0];
    });

    if (user.wrongCode !== undefined) {
      const left = user.wrongCode;
      throw new ApiError(400, "That code isn't right.", {
        code: left > 0 ? `Wrong code. ${left} ${left === 1 ? "try" : "tries"} left.` : 'Too many tries. Select "Send a new code".',
      });
    }
    startSession(res, user);
    res.status(201).json(publicUser(user));
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
router.post("/login", loginLimiter, async (req, res, next) => {
  try {
    assertValid(validateLogin(req.body));
    const phone = normalizePhone(req.body.phone);
    const { rows } = await pool.query(
      `SELECT u.*, s.name AS shop_name, s.area AS shop_area, s.name_ar AS shop_name_ar, s.area_ar AS shop_area_ar
         FROM users u LEFT JOIN shops s ON s.id = u.shop_id WHERE u.phone = $1 AND u.verified`,
      [phone],
    );
    const user = rows[0];
    const typed = String(req.body.password);
    const hash = user ? user.password_hash : DUMMY_HASH;
    const ok = (await bcrypt.compare(typed, hash)) || (/[٠-٩]/.test(typed) && (await bcrypt.compare(latinDigits(typed), hash)));
    if (!user || !ok) throw new ApiError(401, "The phone number or password is incorrect.");
    startSession(res, user);
    res.json(publicUser(user));
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout
router.post("/logout", (req, res) => {
  endSession(res);
  closeArea(res); // the owner's PIN pages too
  res.json({ ok: true });
});

// GET /api/auth/handoff: a guest's token for the home screen icon (null for accounts, which just log in).
router.get("/handoff", requireUser, (req, res) => {
  res.json({ token: req.user.verified === false ? handoffToken(req.user) : null });
});

// POST /api/auth/handoff  { token }
router.post("/handoff", loginLimiter, async (req, res, next) => {
  try {
    const guest = await guestFromHandoff(req.body.token);
    if (!guest) throw new ApiError(410, "This link has expired.");
    startSession(res, guest);
    res.json(publicUser(guest));
  } catch (err) {
    next(err);
  }
});

// GET /api/manifest?t= : the site's install details, opening on this guest's turn.
export function manifestRoute(req, res) {
  const token = /^[\w.-]{20,600}$/.test(req.query.t ?? "") ? req.query.t : null;
  res.set("Cache-Control", "no-store").type("application/manifest+json").send(
    JSON.stringify({ ...manifest, start_url: token ? `/open?t=${token}` : "/" }),
  );
}

// GET /api/me: the account, plus strikes and tickets for customers.
export async function me(req, res, next) {
  try {
    const user = req.user;
    if (user.role === "owner") return res.json({ user: publicUser(user) });

    const now = Date.now();
    const active = await pool.query(
      "SELECT DISTINCT barber_id FROM queue_entries WHERE user_id = $1 AND status IN ('waiting', 'in_chair')",
      [user.id],
    );
    await sweep(active.rows.map((r) => r.barber_id), now);

    const { rows } = await pool.query(
      "SELECT id, status FROM queue_entries WHERE user_id = $1 ORDER BY joined_at DESC LIMIT 50",
      [user.id],
    );
    const activeRows = rows.filter((r) => r.status === "waiting" || r.status === "in_chair");
    const pastRows = rows.filter((r) => r.status !== "waiting" && r.status !== "in_chair").slice(0, 10);
    res.json({
      user: publicUser(user),
      strikes: await strikeStatus(pool, user, now),
      usual: activeRows.length ? null : await usualFor(pool, user.id, now),
      activeTickets: await Promise.all(activeRows.map((r) => ticketView(pool, r.id, now))),
      pastTickets: await Promise.all(pastRows.map((r) => ticketView(pool, r.id, now))),
    });
  } catch (err) {
    next(err);
  }
}

export const meRoute = [requireUser, me];
export default router;
