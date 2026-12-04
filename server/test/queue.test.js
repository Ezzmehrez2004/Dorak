import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { app, CUSTOMER, loginAs, newCustomer, OWNER_SHOP1, pool, resetDb, serviceOf, STRIKED } from "./helpers.js";

beforeEach(resetDb);
after(() => pool.end());

const join = (agent, barberId, type = "walk_in", extra = {}) =>
  agent.post("/api/queue/join").send({ barberId, serviceId: serviceOf(barberId), type, acceptFee: type === "priority", ...extra });

describe("browsing", () => {
  test("barbers list includes live wait and priority info", async () => {
    const res = await request(app).get("/api/barbers");
    assert.equal(res.status, 200);
    assert.equal(res.body.length, 7);
    const mido = res.body.find((b) => b.id === 3);
    assert.equal(mido.priorityFull, true);
    const ramy = res.body.find((b) => b.id === 4);
    assert.equal(ramy.queueLength, 0);
    assert.equal(ramy.waitMinutes, 0);
  });

  test("a barber profile masks other customers' names", async () => {
    const res = await request(app).get("/api/barber?id=1");
    assert.equal(res.status, 200);
    assert.equal(res.body.services.length, 3);
    assert.ok(res.body.queue.every((e) => /^\S+( \S\.)?$/.test(e.displayName)));
    assert.ok(res.body.queue.every((e) => e.phone === undefined && e.customerName === undefined));
  });

  test("bad and unknown barber ids answer 400 and 404", async () => {
    assert.equal((await request(app).get("/api/barber?id=abc")).status, 400);
    assert.equal((await request(app).get("/api/barber?id=1 OR 1=1")).status, 400);
    assert.equal((await request(app).get("/api/barber?id=999")).status, 404);
  });
});

describe("joining a queue", () => {
  test("a customer joins and sees their ticket", async () => {
    const agent = await loginAs(CUSTOMER);
    const res = await join(agent, 1);
    assert.equal(res.status, 201);
    assert.equal(res.body.status, "waiting");
    assert.equal(res.body.position, 6);
    assert.ok(res.body.waitMinutes > 0);
    assert.equal(res.body.history[0].action, "joined");

    const ticket = await agent.get(`/api/ticket?id=${res.body.id}`);
    assert.equal(ticket.status, 200);
    assert.equal(ticket.body.id, res.body.id);
  });

  test("missing service and unticked fee answer 400 with field messages", async () => {
    const agent = await loginAs(CUSTOMER);
    const res = await agent.post("/api/queue/join").send({ barberId: 1, type: "priority" });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.serviceId);
    assert.ok(res.body.error.fields.acceptFee);
  });

  test("a service from another barber is refused", async () => {
    const agent = await loginAs(CUSTOMER);
    const res = await join(agent, 1, "walk_in", { serviceId: serviceOf(2) });
    assert.equal(res.status, 400);
  });

  test("the priority fee is worked out by the server, not taken from the request", async () => {
    const agent = await loginAs(CUSTOMER);
    const res = await join(agent, 1, "priority", { priorityFee: 0 });
    assert.equal(res.status, 201);
    assert.ok(res.body.priorityFee >= 20);
  });

  test("a second active ticket is refused", async () => {
    const agent = await loginAs(CUSTOMER);
    assert.equal((await join(agent, 1)).status, 201);
    const second = await join(agent, 2);
    assert.equal(second.status, 409);
    assert.match(second.body.error.message, /already have ticket/);
  });

  test("priority is refused when the barber already has 2 priority customers waiting", async () => {
    const agent = await loginAs(CUSTOMER);
    const res = await join(agent, 3, "priority");
    assert.equal(res.status, 409);
    assert.ok(res.body.error.fields.type);
    assert.equal((await join(agent, 3, "walk_in")).status, 201);
  });

  test("a customer with 2 recent no-shows can't join as walk-in, but can as priority", async () => {
    const agent = await loginAs(STRIKED);
    const walkIn = await join(agent, 1);
    assert.equal(walkIn.status, 403);
    assert.match(walkIn.body.error.message, /paused until/);
    assert.equal((await join(agent, 1, "priority")).status, 201);
  });

  test("owner accounts can't join queues", async () => {
    const owner = await loginAs(OWNER_SHOP1);
    assert.equal((await join(owner, 1)).status, 403);
  });
});

describe("tickets belong to their customer", () => {
  test("another customer's ticket answers 404 for read, confirm and leave", async () => {
    const mine = await loginAs(CUSTOMER);
    const { body: ticket } = await join(mine, 4);
    const other = await newCustomer();
    assert.equal((await other.get(`/api/ticket?id=${ticket.id}`)).status, 404);
    assert.equal((await other.post("/api/queue/confirm").send({ ticketId: ticket.id })).status, 404);
    assert.equal((await other.post("/api/queue/leave").send({ ticketId: ticket.id })).status, 404);
  });

  test("leaving the queue cancels the ticket and adds no strike", async () => {
    const agent = await loginAs(CUSTOMER);
    const { body: ticket } = await join(agent, 1);
    const res = await agent.post("/api/queue/leave").send({ ticketId: ticket.id });
    assert.equal(res.status, 200);
    assert.equal(res.body.status, "cancelled");
    const me = await agent.get("/api/me");
    assert.equal(me.body.strikes.strikes, 0);
    assert.equal((await agent.post("/api/queue/leave").send({ ticketId: ticket.id })).status, 409);
  });
});

describe("concurrent requests", () => {
  test("10 simultaneous priority joins on a free barber: exactly 2 get in", async () => {
    const agents = await Promise.all(Array.from({ length: 10 }, (_, i) => newCustomer(`Racer ${String.fromCharCode(65 + i)}`)));
    const results = await Promise.all(agents.map((a) => join(a, 4, "priority")));
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 201, 409, 409, 409, 409, 409, 409, 409, 409]);
    const { rows } = await pool.query("SELECT COUNT(*) AS n FROM queue_entries WHERE barber_id = 4 AND type = 'priority' AND status = 'waiting'");
    assert.equal(rows[0].n, 2);
  });

  test("one customer joining two barbers at the same time gets one ticket", async () => {
    const agent = await newCustomer();
    const results = await Promise.all([join(agent, 4), join(agent, 7), join(agent, 2)]);
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 2);
  });
});
