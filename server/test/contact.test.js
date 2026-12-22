import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { FEATURES } from "../../shared/rules.js";
import { sweep } from "../src/services/rules.js";
import { app, CUSTOMER, loginAs, OWNER_SHOP1, OWNER_SHOP2, pool, resetDb, serviceOf } from "./helpers.js";

// As the live site runs: archived features off.
const was = { ...FEATURES };
before(() => Object.assign(FEATURES, { priority: false, push: false, autoMoveBack: false }));
beforeEach(resetDb);
after(() => { Object.assign(FEATURES, was); return pool.end(); });

let n = 0;
const join = async (name, extra = {}) => {
  n += 1;
  const res = await request(app).post("/api/queue/join").send({ barberId: 4, serviceId: serviceOf(4), type: "walk_in", name, phone: `0122${String(n).padStart(7, "0")}`, ...extra });
  assert.equal(res.status, 201);
  return res.body.id;
};
const line = async (owner) => (await owner.get("/api/queue")).body.barbers.find((b) => b.id === 4).queue;
const names = async (owner) => (await line(owner)).map((e) => e.customerName);

describe("messaging and calling", () => {
  test("the shop gets the number and language to write to, only while they're in line", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    const id = await join("Sam", { lang: "en" });
    const [e] = await line(owner);
    assert.match(e.phone, /^0122\d{7}$/);
    assert.equal(e.lang, "en");
    await owner.post("/api/queue/update").send({ entryId: id, status: "no_show" });
    assert.ok(!JSON.stringify((await owner.get("/api/queue")).body).includes(e.phone));
    assert.ok(!JSON.stringify((await request(app).get("/api/barber?id=4")).body).includes("0122"));
  });

  test("messaged people are marked once and logged", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    const id = await join("Omar");
    for (const kind of ["near", "near", "call"]) assert.equal((await owner.post("/api/queue/contacted").send({ entryId: id, kind })).status, 200);
    assert.deepEqual((await line(owner))[0].contacted, ["near", "call"]);
    const { activity } = (await owner.get("/api/queue")).body;
    assert.deepEqual(activity.slice(0, 2).map((a) => a.action), ["called", "messaged"]);
  });

  test("only this shop, only real kinds, never a walk-in without a number", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    const id = await join("Omar");
    const walkIn = (await owner.post("/api/queue/walk-in").send({ barberId: 4 })).body.id;
    assert.equal((await owner.post("/api/queue/contacted").send({ entryId: walkIn, kind: "near" })).status, 404);
    assert.equal((await owner.post("/api/queue/contacted").send({ entryId: id, kind: "constructor" })).status, 400);
    const other = await loginAs(OWNER_SHOP1);
    const customer = await loginAs(CUSTOMER);
    for (const [path, body] of [["contacted", { entryId: id, kind: "near" }], ["postpone", { entryId: id }]]) {
      assert.equal((await other.post(`/api/queue/${path}`).send(body)).status, 404);
      assert.equal((await customer.post(`/api/queue/${path}`).send(body)).status, 403);
      assert.equal((await request(app).post(`/api/queue/${path}`).send(body)).status, 401);
    }
  });
});

describe("push back one place", () => {
  test("a late customer swaps with the one behind, and can be messaged again", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    await owner.post("/api/queue/walk-in").send({ barberId: 4, name: "Chair" });
    const late = await join("Late");
    await join("Next");
    await join("Last");
    await owner.post("/api/queue/contacted").send({ entryId: late, kind: "near" });
    assert.equal((await owner.post("/api/queue/postpone").send({ entryId: late })).status, 200);
    assert.deepEqual(await names(owner), ["Chair", "Next", "Late", "Last"]);
    assert.deepEqual((await line(owner))[2].contacted, []);
    await owner.post("/api/queue/postpone").send({ entryId: late });
    assert.deepEqual(await names(owner), ["Chair", "Next", "Last", "Late"]);
    assert.equal((await owner.post("/api/queue/postpone").send({ entryId: late })).status, 409);
  });

  test("called to the chair but not there: the next sits down and they stay first in line", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    const late = await join("Late");
    await join("Next");
    await join("Last");
    await owner.post("/api/queue/next").send({ barberId: 4, currentId: null });
    assert.equal((await owner.post("/api/queue/postpone").send({ entryId: late })).status, 200);
    const now = await line(owner);
    assert.deepEqual(now.map((e) => [e.customerName, e.status]), [["Next", "in_chair"], ["Late", "waiting"], ["Last", "waiting"]]);
  });
});

describe("the barber decides", () => {
  test("nobody is moved back or removed for not answering", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    await join("First");
    await join("Second");
    await sweep([4], Date.now() + 2 * 3600 * 1000);
    await sweep([4], Date.now() + 3 * 3600 * 1000);
    assert.deepEqual(await names(owner), ["First", "Second"]);
  });

  test("notifications answer 404 while archived", async () => {
    assert.equal((await request(app).get("/api/push/key")).status, 404);
  });
});
