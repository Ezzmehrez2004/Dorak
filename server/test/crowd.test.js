// The demo site's made-up customers (db/crowd.js).
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { keepBusy } from "../db/crowd.js";
import { loginAs, pool, resetDb } from "./helpers.js";

const MIN = 60 * 1000;
const line = async (barberId) =>
  (await pool.query("SELECT id, status, user_id, phone, customer_name, joined_at FROM queue_entries WHERE barber_id = $1 AND status IN ('waiting', 'in_chair') ORDER BY (status = 'in_chair') DESC, joined_at", [barberId])).rows;

beforeEach(async () => {
  await resetDb();
  await pool.query("UPDATE queue_entries SET status = 'served', started_at = joined_at, finished_at = joined_at WHERE status IN ('waiting', 'in_chair')");
  await pool.query("DELETE FROM queue_events");
});

test("fills most lines, leaves two barbers free, and gives nobody a phone number", async () => {
  await keepBusy();
  const sizes = [];
  for (let id = 1; id <= 7; id++) {
    const people = await line(id);
    sizes.push(people.length);
    assert.ok(people.every((e) => e.phone === null));
    if (people.length) assert.equal(people.filter((e) => e.status === "in_chair").length, 1);
  }
  assert.deepEqual(sizes, [5, 3, 4, 0, 6, 3, 0]);
  await keepBusy(); // again straight away: nothing doubles
  assert.equal((await line(1)).length, 5);
});

test("the line moves when the haircut's time is up, and new people come", async () => {
  const start = Date.now();
  await keepBusy(start);
  const before = await line(1);
  for (let m = 1; m <= 50; m++) await keepBusy(start + m * MIN);
  const after = await line(1);
  assert.notEqual(after[0].id, before[0].id);
  assert.equal(after[0].status, "in_chair");
  assert.ok(after.length >= 4 && after.length <= 5);
});

test("a real customer isn't touched or overtaken, and the barber's tap stops everything for a while", async () => {
  const start = Date.now();
  await keepBusy(start);
  const customer = await loginAs("01000000001");
  const joined = await customer.post("/api/queue/join").send({ barberId: 1, serviceId: 1, type: "walk_in", atShop: true });
  assert.equal(joined.status, 201);
  const mine = async () => (await line(1)).findIndex((e) => e.user_id === 1);
  const place = await mine();
  let last = place;
  for (let m = 1; m <= 300; m++) {
    await keepBusy(start + m * MIN);
    const now = await mine();
    assert.ok(now >= 0 && now <= last, `went from ${last} to ${now}`);
    last = now;
  }
  assert.equal(last, 0); // first, waiting for the barber himself to press Next
  assert.equal((await line(1))[0].status, "waiting");

  await resetDb();
  await pool.query("UPDATE queue_entries SET status = 'served', started_at = joined_at, finished_at = joined_at WHERE status IN ('waiting', 'in_chair')");
  await pool.query("DELETE FROM queue_events");
  await keepBusy(start);
  const owner = await loginAs("01000000011");
  assert.equal((await owner.post("/api/queue/next").send({ barberId: 1, currentId: (await line(1))[0].id })).status, 200);
  const tapped = await line(1);
  await keepBusy(start + 9 * MIN);
  assert.deepEqual(await line(1), tapped);
});

test("a closed shop gets nobody new", async () => {
  await pool.query("UPDATE shops SET opens_min = 0, closes_min = 15");
  await keepBusy(Date.parse("2026-12-28T12:00:00Z"));
  assert.equal((await line(1)).length, 0);
});

test("after a quiet night it starts with a new line", async () => {
  const start = Date.now();
  await keepBusy(start);
  const before = (await line(5)).map((e) => e.id);
  await keepBusy(start + 9 * 60 * MIN);
  const after = await line(5);
  assert.equal(after.length, 6);
  assert.ok(after.every((e) => !before.includes(e.id)));
});
