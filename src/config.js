// App-wide settings.

// How often live pages re-fetch the queue (milliseconds).
export const POLL_MS = 30000;
// The barber's own screen refreshes faster.
export const OWNER_POLL_MS = 10000;

/*
 * Where the Express API lives. Leave VITE_API_URL empty when the API is
 * served from the same origin: in development Vite proxies /api to the
 * server (see vite.config.js), and on Netlify a rewrite does the same.
 * Set it (for example https://dorak-api.onrender.com) for a build hosted
 * somewhere without a proxy, such as GitHub Pages.
 */
export const API_URL = (import.meta.env.VITE_API_URL || "").replace(/\/$/, "");

/*
 * For shop owners reading /owners. OWNER_WHATSAPP is the number they message,
 * with the country code and no plus sign (for example 201012345678). While it
 * is empty the button opens a direct message to INSTAGRAM (the page's name,
 * without the @), and with neither the page shows a placeholder. MONTHLY_PRICE (EGP) stays off the
 * page while it is null.
 */
export const OWNER_WHATSAPP = "";
export const INSTAGRAM = "";
export const MONTHLY_PRICE = null;

// Rule numbers are shared with the server so both always agree.
export { FEATURES, RULES, VERIFY } from "../shared/rules.js";
