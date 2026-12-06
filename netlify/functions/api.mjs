/*
 * Runs the Express API (server/src/app.js) as a Netlify Function, so the
 * website, the API and the database are all served from one Netlify site.
 *
 * netlify.toml rewrites /api/* to this function. On a cold start the
 * unchanged Express app starts on a private port (127.0.0.1 only); each
 * web Request is then forwarded to it and the answer returned as is.
 * Locally, the same app runs as a normal server with `npm run server:dev`.
 */
import { getConnectionString } from "@netlify/database";

// Settings for the hosted site. Anything set in the Netlify UI wins.
const env = process.env;
env.NODE_ENV ||= "production"; // Secure cookies: the site is HTTPS only
env.DATABASE_URL ||= getConnectionString(); // Netlify Database (Postgres)
env.CORS_ORIGINS ||= "https://dorak-barber.netlify.app";
env.COOKIE_SAMESITE ||= "lax"; // same site: the browser calls /api on this domain
env.TRUST_PROXY ||= "loopback"; // trust X-Forwarded-For only from this wrapper
env.SMS_MODE ||= "demo";

// Imported after the settings above, because config.js reads them once.
const { createApp } = await import("../../server/src/app.js");

const server = createApp().listen(0, "127.0.0.1");
server.unref(); // never keeps the process alive on its own
await new Promise((resolve, reject) => server.once("listening", resolve).once("error", reject));
const origin = `http://127.0.0.1:${server.address().port}`;

// Never forwarded: hop-by-hop headers, and Netlify's own client-IP headers
// (the wrapper sets X-Forwarded-For itself from context.ip).
const DROP = new Set(["connection", "keep-alive", "transfer-encoding", "host", "x-forwarded-for", "x-nf-client-connection-ip"]);

export default async (request, context) => {
  const url = new URL(request.url);
  // Rewritten requests may arrive as /.netlify/functions/api/...; Express expects /api/...
  const path = url.pathname.replace(/^\/\.netlify\/functions\/api(?=\/|$)/, "/api");

  const headers = new Headers();
  for (const [key, value] of request.headers) if (!DROP.has(key)) headers.set(key, value);
  headers.set("x-forwarded-for", context.ip || "0.0.0.0");
  headers.set("x-forwarded-proto", "https");

  const hasBody = !["GET", "HEAD"].includes(request.method);
  const response = await fetch(origin + path + url.search, {
    method: request.method,
    headers,
    body: hasBody ? await request.arrayBuffer() : undefined,
    redirect: "manual",
  });
  // Rebuild the headers so every Set-Cookie line is kept.
  const out = new Headers();
  for (const [key, value] of response.headers) if (key !== "set-cookie" && !DROP.has(key)) out.set(key, value);
  for (const cookie of response.headers.getSetCookie()) out.append("set-cookie", cookie);
  return new Response(response.body, { status: response.status, headers: out });
};
