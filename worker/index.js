/*
 * Dorak on Cloudflare. The pages in dist/ are handed out by Cloudflare
 * directly; everything under /api comes here and goes to one Durable Object,
 * which holds the database and runs the whole API next to it.
 *
 * One object means one request changes the lines at a time, everywhere in the
 * world, which is exactly what a queue needs. It has room for around a
 * thousand requests a second; fifty busy shops make about ten.
 */
import { handleAsNodeRequest } from "cloudflare:node";
import { DurableObject } from "cloudflare:workers";
import { PREVIEW_BOTS } from "../shared/previewBots.js";

const PORT = 8080;
let server = null; // the Express app, shared if the object restarts in the same place

function storageDriver(storage) {
  return {
    all: (text, values) => storage.sql.exec(text, ...values.map((v) => (ArrayBuffer.isView(v) ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v))).toArray(),
    script: (text) => void storage.sql.exec(text),
    transaction: (work) => storage.transaction(work),
  };
}

export class Dorak extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(() => this.start());
  }

  async start() {
    // Signs the login cookies. Made once and kept beside the database, so there is nothing to set up.
    let secret = this.env.JWT_SECRET || (await this.ctx.storage.get("jwt-secret"));
    if (!secret) {
      secret = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
      await this.ctx.storage.put("jwt-secret", secret);
    }
    process.env.JWT_SECRET = secret;
    process.env.TRUST_PROXY ??= "1";

    // Imported here because the settings above are read once, on import.
    const [{ connect, withTransaction }, { migrate }, { createApp }] = await Promise.all([import("../server/src/db.js"), import("../server/db/schema.js"), import("../server/src/app.js")]);
    connect(storageDriver(this.ctx.storage));
    const applied = await migrate();
    if (applied.includes("0001_tables") && this.env.DEMO_DATA === "true") {
      const { seed } = await import("../server/db/seed.js");
      await withTransaction((client) => seed(client, Date.now(), { password: this.env.DEMO_PASSWORD }));
    }
    server ??= createApp().listen(PORT);
  }

  // The test site only: made-up customers keep its lines busy (server/db/crowd.js).
  async crowd() {
    if (this.env.DEMO_DATA !== "true" || Date.now() - (this.crowdAt ?? 0) < 60_000) return;
    this.crowdAt = Date.now();
    const { keepBusy } = await import("../server/db/crowd.js");
    await keepBusy().catch((err) => console.error("demo customers", err));
  }

  async fetch(request) {
    await this.crowd();
    return handleAsNodeRequest(PORT, request);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // People opening a shop's link get the page itself; only preview robots go on to the API.
    if (!url.pathname.startsWith("/api/") && !PREVIEW_BOTS.test(request.headers.get("User-Agent") ?? "")) return env.ASSETS.fetch(request);
    // The visitor's real address, for the limits on tries. Whatever the visitor claims is replaced.
    const headers = new Headers(request.headers);
    headers.set("X-Forwarded-For", request.headers.get("CF-Connecting-IP") ?? "unknown");
    headers.set("X-Forwarded-Proto", url.protocol.slice(0, -1));
    const id = env.DORAK.idFromName("dorak");
    return env.DORAK.get(id, { locationHint: "eeur" }).fetch(new Request(request, { headers }));
  },
};
