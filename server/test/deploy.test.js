/*
 * Checks for the hosted setup: the demo reset route, the generated
 * demo-data migration, and the Netlify Function wrapper around Express.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { after, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { buildSeedSql, SEED_FILE } from "../db/export-seed-sql.js";
import { app, CUSTOMER, loginAs, pool, resetDb, serviceOf } from "./helpers.js";

beforeEach(resetDb);
after(() => pool.end());

const TOKEN = process.env.DEMO_RESET_TOKEN;

describe("demo reset", () => {
  test("refuses a missing or wrong token", async () => {
    const none = await request(app).post("/api/demo/reset").send({});
    assert.equal(none.status, 403);
    const wrong = await request(app).post("/api/demo/reset").set("X-Demo-Reset-Token", "nope").send({});
    assert.equal(wrong.status, 403);
  });

  test("with the token, reloads the demo data", async () => {
    const customer = await loginAs(CUSTOMER);
    await customer.post("/api/queue/join").send({ barberId: 4, serviceId: serviceOf(4), type: "walk_in" });
    const res = await request(app).post("/api/demo/reset").set("X-Demo-Reset-Token", TOKEN).send({});
    assert.equal(res.status, 200);
    const { rows } = await pool.query("SELECT COUNT(*) AS n FROM queue_entries WHERE barber_id = 4 AND status = 'waiting'");
    assert.equal(rows[0].n, 0);
    const shops = await pool.query("SELECT id FROM shops ORDER BY id");
    assert.deepEqual(shops.rows.map((r) => r.id), [1, 2, 3], "ids restart at 1");
    assert.equal((await loginAs(CUSTOMER).then((a) => a.get("/api/me"))).status, 200);
  });
});

describe("demo-data migration", () => {
  test("the SQL file matches seed.js (run npm run db:export-seed if this fails)", async () => {
    assert.equal(fs.readFileSync(SEED_FILE, "utf8"), await buildSeedSql());
  });
});

describe("Netlify Function wrapper", () => {
  test("serves the API from a web Request, keeping cookies and status codes", async () => {
    process.env.DATABASE_URL ||= process.env.TEST_DATABASE_URL;
    const { default: handler } = await import("../../netlify/functions/api.mjs");
    const ctx = { ip: "41.33.1.1" };
    const base = "https://dorak-barber.netlify.app";

    const health = await handler(new Request(`${base}/.netlify/functions/api/health`), ctx);
    assert.equal(health.status, 200);

    const login = await handler(
      new Request(`${base}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ phone: CUSTOMER, password: "demo1234" }),
      }),
      ctx,
    );
    assert.equal(login.status, 200);
    const cookie = login.headers.getSetCookie()[0];
    assert.match(cookie, /HttpOnly/);

    const me = await handler(new Request(`${base}/api/me`, { headers: { cookie: cookie.split(";")[0] } }), ctx);
    assert.equal((await me.json()).user.phone, CUSTOMER);

    const unknown = await handler(new Request(`${base}/api/nope`), ctx);
    assert.equal(unknown.status, 404);

    // The rate limiter and logs see the visitor's IP, not the wrapper's.
    const { app: wrapped } = await import("./helpers.js");
    assert.equal(wrapped.get("trust proxy"), 0, "the test app itself trusts nothing");
  });
});
