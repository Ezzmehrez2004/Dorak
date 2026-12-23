/*
 * Server settings, read once from environment variables (see .env.example).
 * The server refuses to start if a required secret is missing or weak,
 * instead of silently falling back to an unsafe default.
 */
const env = process.env;
const NODE_ENV = env.NODE_ENV || "development";
const isProduction = NODE_ENV === "production";
const isTest = NODE_ENV === "test";

function required(name) {
  const value = env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. Copy server/.env.example to server/.env and fill it in.`);
  return value;
}

const jwtSecret = required("JWT_SECRET");
if (jwtSecret.length < 32) throw new Error("JWT_SECRET must be at least 32 characters. Generate one with: openssl rand -hex 32");

const smsMode = env.SMS_MODE || "demo";
if (!["demo", "disabled"].includes(smsMode)) throw new Error('SMS_MODE must be "demo" or "disabled".');

const sameSite = (env.COOKIE_SAMESITE || "lax").toLowerCase();
if (!["lax", "strict", "none"].includes(sameSite)) throw new Error('COOKIE_SAMESITE must be "lax", "strict" or "none".');

const demoResetToken = env.DEMO_RESET_TOKEN || null;
if (demoResetToken && demoResetToken.length < 32) throw new Error("DEMO_RESET_TOKEN must be at least 32 characters, or unset.");

const adminToken = env.ADMIN_TOKEN || null;
if (adminToken && adminToken.length < 32) throw new Error("ADMIN_TOKEN must be at least 32 characters, or unset.");

export const config = {
  env: NODE_ENV,
  isProduction,
  isTest,
  port: Number(env.PORT) || 4000,
  databaseFile: env.DATABASE_FILE || "dorak.db", // only when not on Cloudflare
  jwtSecret,
  sessionHours: Number(env.SESSION_HOURS) || 24 * 365, // the shop's phone stays in, and guests are remembered between haircuts
  // Browser origins allowed to call the API with cookies (comma-separated).
  corsOrigins: (env.CORS_ORIGINS || "http://localhost:5173")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean),
  cookie: {
    sameSite,
    // SameSite=None requires Secure; production is always HTTPS.
    secure: isProduction || sameSite === "none",
  },
  // No SMS gateway is connected yet. "demo": the sign-up code is returned to
  // the browser and shown in a labeled box. "disabled": sign-up is refused
  // with a clear message. Codes are never written to the logs.
  smsMode,
  // How often the automatic fair-queue rules run in the background (ms).
  rulesIntervalMs: Number(env.RULES_INTERVAL_MS) || 20000,
  // A number of proxy hops, or an Express keyword such as "loopback".
  trustProxy: env.TRUST_PROXY ? (/^\d+$/.test(env.TRUST_PROXY) ? Number(env.TRUST_PROXY) : env.TRUST_PROXY) : isProduction ? 1 : 0,
  logLevel: env.LOG_LEVEL || (isTest ? "silent" : "info"),
  // Demo sites only: enables POST /api/demo/reset (see routes/demo.js).
  demoResetToken,
  // Enables copying the whole database out and in (see routes/admin.js).
  adminToken,
  // The made-up shops are listed, for trying things out. "true" takes them off
  // the public list; their logins, QR pages and barbers' pages still open.
  hideSampleShops: env.HIDE_SAMPLE_SHOPS === "true",
  // Folder of the built website to serve from this server (e.g. ../dist), or null.
  staticDir: env.STATIC_DIR || null,
};
