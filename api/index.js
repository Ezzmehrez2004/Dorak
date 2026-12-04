/*
 * Vercel entry point: the whole Express API as one Vercel Function.
 * vercel.json sends every /api/* request here and everything else to the
 * React app in dist/. Settings come from the Vercel project's Environment
 * Variables (DATABASE_URL, JWT_SECRET, DEMO_RESET_TOKEN); defaults below.
 */
const env = process.env;
env.NODE_ENV ||= "production"; // Secure cookies: Vercel is HTTPS only
env.DATABASE_SSL ||= "true"; // Neon requires SSL
env.COOKIE_SAMESITE ||= "lax"; // the browser calls /api on the same site
env.SMS_MODE ||= "demo";

// Imported after the settings above, because config.js reads them once.
const { migrate } = await import("../server/db/migrate.js");
const { createApp } = await import("../server/src/app.js");

// Creates the tables and demo data on the first start; afterwards it only
// applies new migrations and never deletes anything.
await migrate();

export default createApp();
