/*
 * Sessions: after login the server signs a JWT holding only the user id
 * and puts it in an httpOnly cookie, so page scripts can't read it.
 * On every request the user is loaded fresh from the database, so a
 * deleted account or changed role takes effect immediately.
 */
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { pool } from "../db.js";
import { ApiError } from "../errors.js";

export const SESSION_COOKIE = "dorak_session";

const cookieOptions = () => ({
  httpOnly: true,
  secure: config.cookie.secure,
  sameSite: config.cookie.sameSite,
  path: "/",
});

export function startSession(res, user) {
  const token = jwt.sign({ sub: String(user.id), v: user.session_version ?? 0 }, config.jwtSecret, {
    algorithm: "HS256",
    expiresIn: `${config.sessionHours}h`,
  });
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions(), maxAge: config.sessionHours * 3600 * 1000 });
}

/*
 * On iPhone, a site added to the home screen starts logged out, which would
 * lose a guest's turn. So the icon opens /open?t=<this>, which signs the same
 * guest in there. Guests only, and only for a day; it can't open an account.
 */
export function handoffToken(user) {
  return jwt.sign({ sub: String(user.id), use: "handoff" }, config.jwtSecret, { algorithm: "HS256", expiresIn: "1d" });
}
export async function guestFromHandoff(token) {
  let payload;
  try {
    payload = jwt.verify(String(token ?? ""), config.jwtSecret, { algorithms: ["HS256"] });
  } catch {
    return null;
  }
  if (payload.use !== "handoff") return null;
  const { rows } = await pool.query("SELECT id, role, name, phone, shop_id, verified FROM users WHERE id = $1 AND role = 'customer' AND NOT verified", [Number(payload.sub)]);
  return rows[0] || null;
}

export function endSession(res) {
  res.clearCookie(SESSION_COOKIE, cookieOptions());
}

// Sets req.user (or null). Never fails: an invalid or expired cookie just means "logged out".
export async function loadUser(req, res, next) {
  req.user = null;
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return next();
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ["HS256"] });
  } catch {
    endSession(res);
    return next();
  }
  // A handoff link opens a session once; it is not a session itself.
  if (payload.use) return next();
  try {
    const { rows } = await pool.query(
      `SELECT u.id, u.role, u.name, u.phone, u.shop_id, u.verified, u.session_version,
              s.name AS shop_name, s.area AS shop_area, s.name_ar AS shop_name_ar, s.area_ar AS shop_area_ar
         FROM users u LEFT JOIN shops s ON s.id = u.shop_id
        WHERE u.id = $1`,
      [Number(payload.sub)],
    );
    req.user = rows[0] && rows[0].session_version === (payload.v ?? 0) ? rows[0] : null; // an older version: the password changed since
    if (!req.user) endSession(res);
    next();
  } catch (err) {
    next(err);
  }
}

export function requireUser(req, res, next) {
  if (!req.user) return next(new ApiError(401, "Log in to continue."));
  next();
}

export function requireRole(role) {
  const messages = {
    customer: "This page is for customer accounts.",
    owner: "Only shop owners can open the dashboard.",
  };
  return (req, res, next) => {
    if (!req.user) return next(new ApiError(401, "Log in to continue."));
    if (req.user.role !== role) return next(new ApiError(403, messages[role]));
    next();
  };
}

export function publicUser(user) {
  return {
    id: user.id,
    role: user.role,
    name: user.name,
    phone: user.phone,
    guest: user.verified === false,
    shop: user.shop_id
      ? { id: user.shop_id, name: user.shop_name, area: user.shop_area, nameAr: user.shop_name_ar, areaAr: user.shop_area_ar }
      : null,
  };
}
