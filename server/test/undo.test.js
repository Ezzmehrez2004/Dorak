import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { app, CUSTOMER, loginAs, newCustomer, OWNER_SHOP1, OWNER_SHOP2, pool, resetDb, serviceOf } from "./helpers.js";

beforeEach(resetDb);
after(() => pool.end());

const row = async (id) => (await pool.query("SELECT * FROM queue_entries WHERE id = $1", [id])).rows[0];
const line = async (owner, id) => (await owner.get("/api/queue")).body.barbers.find((b) => b.id === id);
const undo = (owner, barberId, at) => owner.post("/api/queue/undo").send({ barberId, at });

describe("undoing the last tap", () => {
  test("Next: everyone is back in place, with the haircut's clock still running", async () => {
    const owner = await loginAs(OWNER_SHOP1);
    const before = await line(owner, 1);
    const chair = await row(before.queue[0].id);
    const { body } = await owner.post("/api/queue/next").send({ barberId: 1, currentId: chair.id });
    assert.equal((await undo(owner, 1, body.at)).status, 200);
    const now = await line(owner, 1);
    assert.deepEqual(now.queue.map((e) => [e.id, e.status]), before.queue.map((e) => [e.id, e.status]));
    assert.equal(now.servedToday, before.servedToday);
    const again = await row(chair.id);
    assert.deepEqual([again.started_at, again.finished_at], [chair.started_at, null]);
    assert.equal((await undo(owner, 1, body.at)).status, 409, "only once");
  });

  test("not here: the customer is back and carries no strike", async () => {
    const customer = await loginAs(CUSTOMER);
    const owner = await loginAs(OWNER_SHOP2);
    const { body: ticket } = await customer.post("/api/queue/join").send({ barberId: 4, serviceId: serviceOf(4), type: "walk_in" });
    const strikes = async () => (await customer.get("/api/me")).body.strikes.strikes;
    const waiting = await owner.post("/api/queue/update").send({ entryId: ticket.id, status: "no_show" });
    assert.equal(await strikes(), 1);
    assert.equal((await undo(owner, 4, waiting.body.at)).status, 200);
    assert.equal((await row(ticket.id)).status, "waiting");
    await owner.post("/api/queue/next").send({ barberId: 4, currentId: null });
    const called = await owner.post("/api/queue/next").send({ barberId: 4, currentId: ticket.id, outcome: "no_show" });
    assert.equal((await undo(owner, 4, called.body.at)).status, 200);
    assert.equal((await row(ticket.id)).status, "in_chair");
    assert.equal(await strikes(), 0);
  });

  test("a customer added by mistake leaves no trace, waiting or seated", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    const seated = (await owner.post("/api/queue/walk-in").send({ barberId: 4 })).body;
    assert.equal(seated.status, "in_chair");
    assert.equal((await undo(owner, 4, seated.at)).status, 200);
    assert.equal(await row(seated.id), undefined);
    await owner.post("/api/queue/walk-in").send({ barberId: 4 });
    const waiting = (await owner.post("/api/queue/walk-in").send({ barberId: 4 })).body;
    assert.equal((await undo(owner, 4, waiting.at)).status, 200);
    assert.equal((await line(owner, 4)).queue.length, 1);
  });

  test("refused once the line has moved on, and nothing changes", async () => {
    const owner = await loginAs(OWNER_SHOP1);
    const [a, b] = (await line(owner, 1)).queue;
    const first = await owner.post("/api/queue/next").send({ barberId: 1, currentId: a.id });
    await owner.post("/api/queue/next").send({ barberId: 1, currentId: b.id });
    const before = (await line(owner, 1)).queue;
    assert.equal((await undo(owner, 1, first.body.at)).status, 409);
    assert.deepEqual((await line(owner, 1)).queue.map((e) => e.id), before.map((e) => e.id));
    assert.equal((await undo(owner, 1, Date.now() - 61000)).status, 409);
    assert.equal((await undo(owner, 1, "x")).status, 400);
  });

  test("refused when the finished customer already took a place elsewhere", async () => {
    const customer = await newCustomer();
    const owner = await loginAs(OWNER_SHOP2);
    const { body: ticket } = await customer.post("/api/queue/join").send({ barberId: 4, serviceId: serviceOf(4), type: "walk_in" });
    await owner.post("/api/queue/next").send({ barberId: 4, currentId: null });
    const { body } = await owner.post("/api/queue/next").send({ barberId: 4, currentId: ticket.id });
    assert.equal((await customer.post("/api/queue/join").send({ barberId: 7, serviceId: serviceOf(7), type: "walk_in" })).status, 201);
    assert.equal((await undo(owner, 4, body.at)).status, 409);
    assert.equal((await row(ticket.id)).status, "served");
  });

  test("only the shop's own owner", async () => {
    const owner = await loginAs(OWNER_SHOP1);
    const { body } = await owner.post("/api/queue/walk-in").send({ barberId: 1 });
    assert.equal((await undo(await loginAs(OWNER_SHOP2), 1, body.at)).status, 404);
    assert.equal((await undo(await loginAs(CUSTOMER), 1, body.at)).status, 403);
    assert.equal((await undo(request(app), 1, body.at)).status, 401);
    assert.equal((await row(body.id)).status, "waiting");
  });
});

describe("the shop link's preview", () => {
  const as = (agent, path) => request(app).get(path).set("User-Agent", agent);
  test("WhatsApp gets the shop's name, safely written", async () => {
    await pool.query("UPDATE shops SET name_ar = 'قص \"و<b>' WHERE id = 2");
    const res = await as("WhatsApp/2.23.20.0", "/shop/2");
    assert.equal(res.status, 200);
    assert.match(res.text, /og:title" content="احجز دورك في قص &#34;و&#60;b&#62;"/);
    assert.match(res.text, /og:image" content="http:\/\/[^"]+\/icons\/icon-512\.png"/);
    assert.equal((await as("WhatsApp/2.23.20.0", "/shop/999")).status, 404);
    assert.equal((await as("WhatsApp/2.23.20.0", "/shop/x")).status, 404);
  });
  test("people are never sent the robots' page", async () => {
    assert.doesNotMatch((await as("Mozilla/5.0 (iPhone)", "/shop/2")).text, /og:title/);
  });
});
