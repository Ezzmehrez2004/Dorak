import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { sweep } from "../src/services/rules.js";
import { app, CUSTOMER, loginAs, OWNER_SHOP1, OWNER_SHOP2, pool, resetDb, serviceOf } from "./helpers.js";

beforeEach(resetDb);
after(() => pool.end());

const HOUR = 3600 * 1000;
const barber = async (owner, id) => (await owner.get("/api/queue")).body.barbers.find((b) => b.id === id);
const guest = { name: "سامي علي", phone: "01112223334", type: "walk_in" };

describe("walk-ins and Next", () => {
  test("one tap adds someone with no name or phone, and counts in the public wait", async () => {
    const owner = await loginAs(OWNER_SHOP1);
    const before = (await request(app).get("/api/barber?id=1")).body;
    const res = await owner.post("/api/queue/walk-in").send({ barberId: 1 });
    assert.equal(res.status, 201);
    assert.equal(res.body.status, "waiting");
    const after = (await request(app).get("/api/barber?id=1")).body;
    assert.equal(after.queueLength, before.queueLength + 1);
    assert.ok(after.waitMinutes > before.waitMinutes);
  });

  test("the first walk-in sits straight down; the rules never move walk-ins back", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    assert.equal((await owner.post("/api/queue/walk-in").send({ barberId: 4 })).body.status, "in_chair");
    const second = (await owner.post("/api/queue/walk-in").send({ barberId: 4, name: "Omar" })).body;
    await sweep([4], Date.now() + HOUR);
    const { rows } = await pool.query("SELECT status, moved_back FROM queue_entries WHERE id = $1", [second.id]);
    assert.deepEqual(rows[0], { status: "waiting", moved_back: 0 });
  });

  test("Next finishes one customer and seats the next; a double tap can't skip anyone", async () => {
    const owner = await loginAs(OWNER_SHOP1);
    const [chair, second] = (await barber(owner, 1)).queue;
    const taps = await Promise.all([1, 2].map(() => owner.post("/api/queue/next").send({ barberId: 1, currentId: chair.id })));
    assert.deepEqual(taps.map((t) => t.status).sort(), [200, 409]);
    const now = (await barber(owner, 1)).queue;
    assert.equal(now[0].id, second.id);
    assert.equal(now[0].status, "in_chair");
  });

  test("Next with an empty line just frees the chair, and works from an empty chair", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    const { id } = (await owner.post("/api/queue/walk-in").send({ barberId: 4 })).body;
    const next = async (currentId) => {
      const { at, ...rest } = (await owner.post("/api/queue/next").send({ barberId: 4, currentId })).body;
      assert.ok(at);
      return rest;
    };
    assert.deepEqual(await next(id), { finishedId: id, seatedId: null });
    assert.deepEqual(await next(null), { finishedId: null, seatedId: null });
  });

  test("called but not there: recorded as a no-show", async () => {
    const owner = await loginAs(OWNER_SHOP1);
    const [chair] = (await barber(owner, 1)).queue;
    assert.equal((await owner.post("/api/queue/next").send({ barberId: 1, currentId: chair.id, outcome: "no_show" })).status, 200);
    assert.equal((await pool.query("SELECT status FROM queue_entries WHERE id = $1", [chair.id])).rows[0].status, "no_show");
  });

  test("only the shop's own owner can do either", async () => {
    const customer = await loginAs(CUSTOMER);
    const other = await loginAs(OWNER_SHOP2);
    for (const path of ["/api/queue/walk-in", "/api/queue/next"]) {
      assert.equal((await request(app).post(path).send({ barberId: 1 })).status, 401);
      assert.equal((await customer.post(path).send({ barberId: 1 })).status, 403);
      assert.equal((await other.post(path).send({ barberId: 1 })).status, 404);
    }
  });

  test("a service from another barber is refused", async () => {
    const owner = await loginAs(OWNER_SHOP1);
    assert.equal((await owner.post("/api/queue/walk-in").send({ barberId: 1, serviceId: serviceOf(2) })).status, 400);
  });

  test("a forgotten chair is flagged, then closed, and yesterday's line is cleared", async () => {
    const owner = await loginAs(OWNER_SHOP1);
    await pool.query("UPDATE queue_entries SET started_at = now() - interval '90 minutes' WHERE barber_id = 1 AND status = 'in_chair'");
    assert.equal((await request(app).get("/api/barber?id=1")).body.stale, true);
    await owner.post("/api/queue/walk-in").send({ barberId: 1 });
    await sweep([1], Date.now() + 14 * HOUR);
    assert.equal((await barber(owner, 1)).queue.length, 0);
  });
});

describe("joining without an account", () => {
  test("a name and number are enough, and this device can follow the ticket", async () => {
    const phone = request.agent(app);
    const res = await phone.post("/api/queue/join").send({ ...guest, barberId: 4, serviceId: serviceOf(4) });
    assert.equal(res.status, 201);
    const me = (await phone.get("/api/me")).body;
    assert.equal(me.user.guest, true);
    assert.equal(me.activeTickets[0].id, res.body.id);
    assert.equal((await phone.post("/api/queue/leave").send({ ticketId: res.body.id })).status, 200);
  });

  test("the QR code on the wall skips the on-my-way question", async () => {
    const here = await request.agent(app).post("/api/queue/join").send({ ...guest, barberId: 4, serviceId: serviceOf(4), atShop: true });
    assert.equal(here.body.confirm.state, "confirmed");
    assert.equal(here.body.source, "qr");
  });

  test("details are checked, Arabic digits work, and one number holds one place", async () => {
    const bad = await request(app).post("/api/queue/join").send({ barberId: 4, serviceId: serviceOf(4), type: "walk_in" });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.error.fields.name && bad.body.error.fields.phone);
    const send = (barberId) => request(app).post("/api/queue/join").send({ ...guest, phone: "٠١١١٢٢٢٣٣٣٤", barberId, serviceId: serviceOf(barberId) });
    const both = await Promise.all([send(4), send(7)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
  });

  test("typing someone's number never opens their account", async () => {
    const stranger = request.agent(app);
    const res = await stranger.post("/api/queue/join").send({ ...guest, phone: CUSTOMER, barberId: 4, serviceId: serviceOf(4) });
    assert.equal(res.status, 201);
    const me = (await stranger.get("/api/me")).body;
    assert.equal(me.user.guest, true);
    assert.equal(me.pastTickets.length, 0);
    const real = await loginAs(CUSTOMER);
    assert.equal((await real.get("/api/me")).body.user.guest, false);
  });

  test("no-shows follow a guest's number", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    for (let i = 0; i < 2; i++) {
      const { body } = await request(app).post("/api/queue/join").send({ ...guest, barberId: 4, serviceId: serviceOf(4) });
      await owner.post("/api/queue/update").send({ entryId: body.id, status: "no_show" });
    }
    assert.equal((await request(app).post("/api/queue/join").send({ ...guest, barberId: 4, serviceId: serviceOf(4) })).status, 403);
  });
});
