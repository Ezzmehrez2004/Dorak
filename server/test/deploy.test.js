/*
 * Checks for running the site: the demo reset, creating the tables, and
 * copying the database out and in.
 */
import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { migrate } from "../db/schema.js";
import { withTransaction } from "../src/db.js";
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

describe("tables", () => {
  test("starting again changes nothing", async () => {
    assert.deepEqual(await migrate(), []);
    assert.equal((await pool.query("SELECT COUNT(*) AS n FROM shops")).rows[0].n, 3);
  });
  test("a step that fails leaves nothing half done, and the site keeps working", async () => {
    await assert.rejects(withTransaction(async (client) => {
      await client.query("UPDATE shops SET name = 'X'");
      await client.query("INSERT INTO nowhere VALUES (1)");
    }));
    assert.equal((await pool.query("SELECT COUNT(*) AS n FROM shops WHERE name = 'X'")).rows[0].n, 0);
  });
});

describe("backup and restore", () => {
  const ADMIN = { "X-Admin-Token": process.env.ADMIN_TOKEN };
  const readAll = async () => {
    const out = {};
    const { tables } = (await request(app).get("/api/admin/export").set(ADMIN)).body;
    for (const table of tables) {
      out[table] = [];
      for (let after = 0; after !== null; ) {
        const page = (await request(app).get(`/api/admin/export?table=${table}&after=${after}`).set(ADMIN)).body;
        out[table].push(...page.rows);
        after = page.after;
      }
    }
    return out;
  };
  test("everything comes back as it was, photos and passwords included", async () => {
    await pool.query("INSERT INTO barber_photos (barber_id, mime, data) VALUES (4, 'image/jpeg', $1)", [Buffer.from([255, 216, 255, 0, 7])]);
    await pool.query("UPDATE shops SET days_off = $1 WHERE id = 2", [[1, 5]]);
    const before = await readAll();
    assert.ok(before.queue_entries.length > 10);
    assert.equal((await request(app).post("/api/admin/import").set(ADMIN).send({ begin: true })).status, 200);
    assert.deepEqual((await request(app).get("/api/shops")).body, []);
    for (const [table, rows] of Object.entries(before)) assert.equal((await request(app).post("/api/admin/import").set(ADMIN).send({ table, rows })).body.added, rows.length, table);
    assert.deepEqual(await readAll(), before);
    assert.deepEqual([...(await request(app).get("/api/photos/1")).body], [255, 216, 255, 0, 7]);
    const customer = await loginAs(CUSTOMER);
    const { rows } = await pool.query("SELECT MAX(id) AS n FROM queue_entries");
    const joined = await customer.post("/api/queue/join").send({ barberId: 4, serviceId: serviceOf(4), type: "walk_in" });
    assert.equal(joined.body.id, rows[0].n + 1, "numbers carry on");
  });
  test("only with the token", async () => {
    for (const token of ["", "nope", "x".repeat(40)]) {
      assert.equal((await request(app).get("/api/admin/export?table=users").set("X-Admin-Token", token)).status, 403);
      assert.equal((await request(app).post("/api/admin/import").set("X-Admin-Token", token).send({ begin: true })).status, 403);
    }
    assert.equal((await request(app).get("/api/admin/export?table=sqlite_master").set(ADMIN)).status, 400);
  });
});
