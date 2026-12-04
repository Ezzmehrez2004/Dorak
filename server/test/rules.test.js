/*
 * Phase 4 evidence: the fair-queue workflow rules. Time is moved forward
 * by rewriting timestamps in the database, then a normal API read runs
 * the rules, exactly as in production.
 */
import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import { CUSTOMER, loginAs, newCustomer, OWNER_SHOP2, pool, resetDb, serviceOf } from "./helpers.js";

beforeEach(resetDb);
after(() => pool.end());

// Pretend the "on my way" question was asked this many minutes ago.
const askedMinutesAgo = (entryId, minutes) =>
  pool.query("UPDATE queue_entries SET confirm_requested_at = now() - make_interval(mins => $2) WHERE id = $1", [entryId, minutes]);

const joinRamy = (agent) => agent.post("/api/queue/join").send({ barberId: 4, serviceId: serviceOf(4), type: "walk_in" });

describe("on my way confirmation", () => {
  test("joining an empty queue asks for confirmation straight away", async () => {
    const agent = await loginAs(CUSTOMER);
    const { body } = await joinRamy(agent);
    assert.equal(body.confirm.state, "asked");
    assert.equal(body.confirm.minutesLeft, 10);
    assert.deepEqual(body.history.map((h) => h.action), ["joined", "confirm_requested"]);
  });

  test("third in line is not asked yet", async () => {
    const agent = await loginAs(CUSTOMER);
    const { body } = await agent.post("/api/queue/join").send({ barberId: 1, serviceId: serviceOf(1), type: "walk_in" });
    assert.equal(body.confirm.state, "not_yet");
  });

  test("confirming in time keeps the place", async () => {
    const agent = await loginAs(CUSTOMER);
    const { body: ticket } = await joinRamy(agent);
    const res = await agent.post("/api/queue/confirm").send({ ticketId: ticket.id });
    assert.equal(res.body.confirm.state, "confirmed");
    await askedMinutesAgo(ticket.id, 30);
    const later = await agent.get(`/api/ticket?id=${ticket.id}`);
    assert.equal(later.body.movedBack, 0);
    assert.equal(later.body.status, "waiting");
  });

  test("missing the deadline moves you behind the others, then a second miss is a no-show", async () => {
    const me = await loginAs(CUSTOMER);
    const { body: ticket } = await joinRamy(me);
    // Two more walk-ins join after me.
    const others = [await newCustomer("Other One"), await newCustomer("Other Two")];
    for (const o of others) assert.equal((await joinRamy(o)).status, 201);

    await askedMinutesAgo(ticket.id, 11);
    let view = (await me.get(`/api/ticket?id=${ticket.id}`)).body;
    assert.equal(view.status, "waiting");
    assert.equal(view.movedBack, 1);
    assert.equal(view.position, 3, "moved to the back of the walk-ins");
    assert.ok(view.history.some((h) => h.action === "moved_back" && h.actor === "system"));

    // Work through the queue so I'm near the front again and get asked a second time.
    await pool.query("UPDATE queue_entries SET confirmed_at = now() WHERE barber_id = 4 AND id <> $1", [ticket.id]);
    await pool.query("UPDATE queue_entries SET status = 'cancelled', finished_at = now() WHERE barber_id = 4 AND id <> $1", [ticket.id]);
    view = (await me.get(`/api/ticket?id=${ticket.id}`)).body;
    assert.equal(view.confirm.state, "asked");

    await askedMinutesAgo(ticket.id, 11);
    view = (await me.get(`/api/ticket?id=${ticket.id}`)).body;
    assert.equal(view.status, "no_show");
    assert.equal(view.history.at(-1).action, "auto_no_show");

    const account = (await me.get("/api/me")).body;
    assert.equal(account.strikes.strikes, 1);
  });

  test("confirming after the deadline has passed is refused, because the rules run first", async () => {
    const agent = await loginAs(CUSTOMER);
    const { body: ticket } = await joinRamy(agent);
    await pool.query("UPDATE queue_entries SET moved_back = 1 WHERE id = $1", [ticket.id]);
    await askedMinutesAgo(ticket.id, 11);
    const res = await agent.post("/api/queue/confirm").send({ ticketId: ticket.id });
    assert.equal(res.status, 409);
    const view = (await agent.get(`/api/ticket?id=${ticket.id}`)).body;
    assert.equal(view.status, "no_show");
  });

  test("two automatic no-shows pause walk-in joining", async () => {
    const agent = await newCustomer();
    for (let i = 0; i < 2; i++) {
      const { body: t } = await joinRamy(agent);
      await pool.query("UPDATE queue_entries SET moved_back = 1 WHERE id = $1", [t.id]);
      await askedMinutesAgo(t.id, 11);
      assert.equal((await agent.get(`/api/ticket?id=${t.id}`)).body.status, "no_show");
    }
    const me = (await agent.get("/api/me")).body;
    assert.equal(me.strikes.blocked, true);
    assert.equal((await joinRamy(agent)).status, 403);
  });
});

describe("audit trail", () => {
  test("the owner dashboard shows who changed what, including automatic rules", async () => {
    const customer = await loginAs(CUSTOMER);
    const { body: ticket } = await joinRamy(customer);
    await askedMinutesAgo(ticket.id, 11);

    const owner = await loginAs(OWNER_SHOP2);
    const dash = (await owner.get("/api/queue")).body;
    const mine = dash.activity.filter((a) => a.entryId === ticket.id).map((a) => [a.actor, a.action]);
    assert.deepEqual(mine.reverse().slice(0, 3), [
      ["customer", "joined"],
      ["system", "confirm_requested"],
      ["system", "moved_back"],
    ]);

    await owner.post("/api/queue/update").send({ entryId: ticket.id, status: "no_show" });
    const after = (await owner.get("/api/queue")).body;
    assert.equal(after.activity[0].action, "no_show");
    assert.equal(after.activity[0].actor, "owner");
  });

  test("events are recorded in the same transaction as the change", async () => {
    const agent = await loginAs(CUSTOMER);
    const { body: ticket } = await joinRamy(agent);
    await agent.post("/api/queue/leave").send({ ticketId: ticket.id });
    const { rows } = await pool.query("SELECT action FROM queue_events WHERE entry_id = $1 ORDER BY id", [ticket.id]);
    assert.deepEqual(rows.map((r) => r.action), ["joined", "confirm_requested", "left"]);
  });
});
