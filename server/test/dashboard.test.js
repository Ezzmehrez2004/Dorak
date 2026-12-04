import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { app, CUSTOMER, loginAs, OWNER_SHOP1, OWNER_SHOP2, pool, resetDb, serviceOf } from "./helpers.js";

beforeEach(resetDb);
after(() => pool.end());

const ticketsOf = async (barberId) =>
  (await pool.query("SELECT id, status FROM queue_entries WHERE barber_id = $1 AND status IN ('waiting','in_chair') ORDER BY id", [barberId])).rows;

describe("shop dashboard", () => {
  test("an owner sees only their own shop's barbers, with full names", async () => {
    const owner = await loginAs(OWNER_SHOP1);
    const res = await owner.get("/api/queue");
    assert.equal(res.status, 200);
    assert.equal(res.body.shop.name, "Salon El Ostaz");
    assert.deepEqual(res.body.barbers.map((b) => b.id), [1, 2]);
    assert.equal(res.body.barbers[0].queue[0].customerName, "Mostafa Hany");
  });

  test("customers can't open the dashboard or change tickets", async () => {
    const customer = await loginAs(CUSTOMER);
    assert.equal((await customer.get("/api/queue")).status, 403);
    assert.equal((await customer.post("/api/queue/update").send({ entryId: 1, status: "served" })).status, 403);
  });

  test("an owner can't change another shop's ticket", async () => {
    const [ticket] = await ticketsOf(3); // Mido Saber, shop 2
    const owner = await loginAs(OWNER_SHOP1);
    const res = await owner.post("/api/queue/update").send({ entryId: ticket.id, status: "served" });
    assert.equal(res.status, 404);
    const after = await pool.query("SELECT status FROM queue_entries WHERE id = $1", [ticket.id]);
    assert.equal(after.rows[0].status, ticket.status);
  });

  test("serve, then seat the next customer", async () => {
    const owner = await loginAs(OWNER_SHOP1);
    const [inChair, next] = await ticketsOf(1);
    assert.equal(inChair.status, "in_chair");
    const servedBefore = (await owner.get("/api/queue")).body.barbers[0].servedToday;

    const blocked = await owner.post("/api/queue/update").send({ entryId: next.id, status: "in_chair" });
    assert.equal(blocked.status, 409, "chair is busy");

    assert.equal((await owner.post("/api/queue/update").send({ entryId: inChair.id, status: "served" })).status, 200);
    assert.equal((await owner.post("/api/queue/update").send({ entryId: next.id, status: "in_chair" })).status, 200);

    const dash = (await owner.get("/api/queue")).body;
    assert.equal(dash.barbers[0].servedToday, servedBefore + 1);
  });

  test("invalid moves are refused", async () => {
    const owner = await loginAs(OWNER_SHOP1);
    const [inChair, waiting] = await ticketsOf(1);
    assert.equal((await owner.post("/api/queue/update").send({ entryId: waiting.id, status: "served" })).status, 409);
    assert.equal((await owner.post("/api/queue/update").send({ entryId: inChair.id, status: "deleted" })).status, 400);
    assert.equal((await owner.post("/api/queue/update").send({ entryId: "x", status: "served" })).status, 400);
  });

  test("an owner marking a no-show adds a strike to that customer", async () => {
    const customer = await loginAs(CUSTOMER);
    const { body: ticket } = await customer.post("/api/queue/join").send({ barberId: 4, serviceId: serviceOf(4), type: "walk_in" });
    const owner = await loginAs(OWNER_SHOP2);
    assert.equal((await owner.post("/api/queue/update").send({ entryId: ticket.id, status: "no_show" })).status, 200);
    assert.equal((await customer.get("/api/me")).body.strikes.strikes, 1);
  });
});

describe("reviews", () => {
  const DEMO_VISIT = 10; // seeded served visit for the demo customer (Youssef Nader)

  test("full visit: join, seat, serve, review, then delete the review", async () => {
    const customer = await loginAs(CUSTOMER);
    const { body: ticket } = await customer.post("/api/queue/join").send({ barberId: 4, serviceId: serviceOf(4), type: "walk_in" });

    const early = await customer.post("/api/reviews").send({ ticketId: ticket.id, rating: 5 });
    assert.equal(early.status, 403, "no review before the visit");

    const owner = await loginAs(OWNER_SHOP2);
    await owner.post("/api/queue/update").send({ entryId: ticket.id, status: "in_chair" });
    await owner.post("/api/queue/update").send({ entryId: ticket.id, status: "served" });

    const review = await customer.post("/api/reviews").send({ ticketId: ticket.id, rating: 4, comment: "  Sharp work  " });
    assert.equal(review.status, 201);
    assert.equal(review.body.comment, "Sharp work");
    assert.equal(review.body.customerName, "Demo C.");

    const profile = await request(app).get("/api/barber?id=4");
    assert.equal(profile.body.reviewCount, 1);
    assert.equal(profile.body.rating, 4);

    assert.equal((await customer.post("/api/reviews").send({ ticketId: ticket.id, rating: 5 })).status, 409);

    assert.equal((await customer.delete(`/api/reviews/${review.body.id}`)).status, 204);
    assert.equal((await request(app).get("/api/barber?id=4")).body.reviewCount, 0);
  });

  test("review validation", async () => {
    const customer = await loginAs(CUSTOMER);
    const res = await customer.post("/api/reviews").send({ ticketId: DEMO_VISIT, rating: 9, comment: "x".repeat(301) });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.rating);
    assert.ok(res.body.error.fields.comment);
  });

  test("you can't delete someone else's review", async () => {
    const customer = await loginAs(CUSTOMER);
    assert.equal((await customer.delete("/api/reviews/1")).status, 404);
    const { rowCount } = await pool.query("SELECT 1 FROM reviews WHERE id = 1");
    assert.equal(rowCount, 1);
  });
});
