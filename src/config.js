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

// Rule numbers are shared with the server so both always agree.
export { FEATURES, RULES, VERIFY } from "../shared/rules.js";
