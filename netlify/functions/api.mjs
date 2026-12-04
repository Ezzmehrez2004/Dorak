/*
 * Runs the Express API (server/src/app.js) as a Netlify Function, so the
 * website, the API and the database are all served from one Netlify site.
 *
 * netlify.toml rewrites /api/* to this function. Netlify hands it a web
 * Request; light-my-request feeds that into the unchanged Express app and
 * the result is returned as a web Response. Locally, the same app runs as
 * a normal server with `npm run server:dev`.
 */
import { getConnectionString } from "@netlify/database";
import inject from "light-my-request";

// Settings for the hosted site. Anything set in the Netlify UI wins.
const env = process.env;
env.NODE_ENV ||= "production"; // Secure cookies: the site is HTTPS only
env.DATABASE_URL ||= getConnectionString(); // Netlify Database (Postgres)
env.CORS_ORIGINS ||= "https://dorak-barber.netlify.app";
env.COOKIE_SAMESITE ||= "lax"; // same site: the browser calls /api on this domain
env.TRUST_PROXY ||= "0"; // the client IP is passed in directly below
env.SMS_MODE ||= "demo";

// Imported after the settings above, because config.js reads them once.
const { createApp } = await import("../../server/src/app.js");
const app = createApp();

// Headers we never pass through: Netlify's own forwarding headers would
// confuse the rate limiter, which gets the real client IP instead.
const DROP = new Set(["x-forwarded-for", "x-nf-client-connection-ip", "connection", "content-length"]);

export default async (request, context) => {
  const url = new URL(request.url);
  // Rewritten requests may arrive as /.netlify/functions/api/...; Express expects /api/...
  const path = url.pathname.replace(/^\/\.netlify\/functions\/api(?=\/|$)/, "/api");

  const headers = {};
  for (const [key, value] of request.headers) if (!DROP.has(key)) headers[key] = value;

  const hasBody = !["GET", "HEAD"].includes(request.method);
  const response = await inject(app, {
    method: request.method,
    url: path + url.search,
    headers,
    payload: hasBody ? Buffer.from(await request.arrayBuffer()) : undefined,
    remoteAddress: context.ip || "0.0.0.0",
  });

  const out = new Headers();
  for (const [key, value] of Object.entries(response.headers)) {
    if (value === undefined || key === "transfer-encoding" || key === "connection") continue;
    for (const v of Array.isArray(value) ? value : [value]) out.append(key, String(v)); // several Set-Cookie lines stay separate
  }
  const noBody = response.statusCode === 204 || response.statusCode === 304 || request.method === "HEAD";
  return new Response(noBody ? null : response.rawPayload, { status: response.statusCode, headers: out });
};
