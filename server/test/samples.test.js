// HIDE_SAMPLE_SHOPS takes the made-up shops off the public list; whoever has the link or login can still use them.
import assert from "node:assert/strict";
import { after, afterEach, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { config } from "../src/config.js";
import { app, loginAs, OWNER_SHOP1, pool, resetDb } from "./helpers.js";

beforeEach(async () => {
  await resetDb();
  config.hideSampleShops = true;
});
afterEach(() => {
  config.hideSampleShops = false;
});
after(() => pool.end());

describe("made-up shops, hidden", () => {
  test("customers don't see them; a real shop is listed", async () => {
    assert.deepEqual((await request(app).get("/api/barbers")).body, []);
    assert.deepEqual((await request(app).get("/api/shops")).body, []);

    const { rows } = await pool.query("INSERT INTO shops (name, area, address, hours) VALUES ('Real Shop', 'Dokki', '1 Test St.', '') RETURNING id");
    await pool.query("INSERT INTO barbers (shop_id, name, specialty, years) VALUES ($1, 'Real Barber', 'Cuts', 3)", [rows[0].id]);
    assert.deepEqual((await request(app).get("/api/barbers")).body.map((b) => b.name), ["Real Barber"]);
    assert.deepEqual((await request(app).get("/api/shops")).body.map((s) => s.name), ["Real Shop"]);
  });

  test("their QR page, barber page and login still work", async () => {
    const shop = await request(app).get("/api/barbers?shopId=1");
    assert.deepEqual(shop.body.map((b) => b.id).sort(), [1, 2]);
    assert.equal((await request(app).get("/api/barber?id=1")).status, 200);
    const owner = await loginAs(OWNER_SHOP1);
    assert.equal((await owner.get("/api/queue")).status, 200);
  });
});
