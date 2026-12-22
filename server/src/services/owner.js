/*
 * The owner's own area: settings and numbers. The shop's phone stays logged
 * in all day in the barbers' hands, so this needs a PIN only the owner knows.
 * Unlocking lasts a few minutes and is tied to the current PIN.
 */
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { pool } from "../db.js";
import { ApiError } from "../errors.js";

const COOKIE = "dorak_owner";
const UNLOCK_MINUTES = 15;
const MAX_TRIES = 5;
const LOCK_MINUTES = 15;
const ROUNDS = config.isTest ? 4 : 10;

const cookie = () => ({ httpOnly: true, secure: config.cookie.secure, sameSite: "strict", path: "/api/manage" });
const pinMark = (hash) => crypto.createHash("sha256").update(hash).digest("hex").slice(0, 16);
const secrets = async (userId) => (await pool.query("SELECT password_hash, pin_hash FROM users WHERE id = $1 AND role = 'owner'", [userId])).rows[0];

export const isPin = (value) => typeof value === "string" && /^\d{4,8}$/.test(value);

export function openArea(res, userId, pinHash) {
  const token = jwt.sign({ sub: String(userId), use: "owner-area", pin: pinMark(pinHash) }, config.jwtSecret, { algorithm: "HS256", expiresIn: `${UNLOCK_MINUTES}m` });
  res.cookie(COOKIE, token, { ...cookie(), maxAge: UNLOCK_MINUTES * 60 * 1000 });
}
export const closeArea = (res) => res.clearCookie(COOKIE, cookie());

function unlocked(req, pinHash) {
  if (!pinHash) return false;
  try {
    const p = jwt.verify(req.cookies?.[COOKIE] ?? "", config.jwtSecret, { algorithms: ["HS256"] });
    return p.use === "owner-area" && p.sub === String(req.user.id) && p.pin === pinMark(pinHash);
  } catch {
    return false;
  }
}

export async function areaState(req) {
  const { pin_hash: pin } = await secrets(req.user.id);
  return { hasPin: !!pin, unlocked: unlocked(req, pin) };
}

// Everything behind the PIN. Using it keeps it open; leaving it alone locks it.
export async function requireArea(req, res, next) {
  try {
    const { pin_hash: pin } = await secrets(req.user.id);
    if (!unlocked(req, pin)) throw new ApiError(423, "Enter the owner PIN.");
    openArea(res, req.user.id, pin);
    next();
  } catch (err) {
    next(err);
  }
}

/*
 * A PIN is short, so guesses are counted in the database, where restarting
 * or using another phone doesn't reset them. The guess is counted before it
 * is checked, so guesses sent at the same moment can't share one try.
 */
export async function checkPin(userId, pin) {
  const { rows } = await pool.query(
    `UPDATE users SET
        pin_tries = CASE WHEN pin_locked_until <= now() THEN 1 ELSE pin_tries + 1 END,
        pin_locked_until = CASE WHEN pin_locked_until <= now() THEN NULL
                                WHEN pin_tries + 1 >= $2 THEN now() + make_interval(mins => $3) END
      WHERE id = $1 AND pin_hash IS NOT NULL AND (pin_locked_until IS NULL OR pin_locked_until <= now())
      RETURNING pin_hash, pin_tries`,
    [userId, MAX_TRIES, LOCK_MINUTES],
  );
  if (!rows[0]) throw new ApiError(429, `Too many wrong PINs. Try again in ${LOCK_MINUTES} minutes.`);
  if (!isPin(pin) || !(await bcrypt.compare(pin, rows[0].pin_hash))) {
    throw new ApiError(400, "Wrong PIN.", { pin: "Wrong PIN." });
  }
  await pool.query("UPDATE users SET pin_tries = 0, pin_locked_until = NULL WHERE id = $1", [userId]);
  return rows[0].pin_hash;
}

export async function checkPassword(userId, password) {
  const { password_hash: hash } = await secrets(userId);
  if (!(await bcrypt.compare(String(password ?? ""), hash))) throw new ApiError(400, "The password is wrong.", { password: "The password is wrong." });
}

export async function setPin(userId, pin) {
  if (!isPin(pin)) throw new ApiError(400, "Use 4 to 8 digits.", { pin: "Use 4 to 8 digits." });
  const hash = await bcrypt.hash(pin, ROUNDS);
  await pool.query("UPDATE users SET pin_hash = $2, pin_tries = 0, pin_locked_until = NULL WHERE id = $1", [userId, hash]);
  return hash;
}

export async function setPassword(userId, password) {
  const { rows } = await pool.query(
    "UPDATE users SET password_hash = $2, session_version = session_version + 1 WHERE id = $1 RETURNING id, session_version",
    [userId, await bcrypt.hash(password, config.isTest ? 4 : 12)],
  );
  return rows[0];
}
