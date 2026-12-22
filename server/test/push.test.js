import assert from "node:assert/strict";
import fs from "node:fs";
import { after, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { manifest } from "../../shared/manifest.js";
import { FEATURES } from "../../shared/rules.js";
import { forgetKeys, isPushEndpoint, transport } from "../src/services/push.js";
import { sweep } from "../src/services/rules.js";
import { app, CUSTOMER, loginAs, OWNER_SHOP2, pool, resetDb, serviceOf } from "./helpers.js";

let sent = [];
beforeEach(async () => {
  await resetDb();
  forgetKeys();
  sent = [];
  transport.send = async (sub, payload, options) => { sent.push({ to: sub.endpoint, ...JSON.parse(payload), options }); };
});
after(() => pool.end());

let n = 0;
const sub = (id) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${id}`, keys: { p256dh: "BPhone_key-1", auth: "secret_1" } });
async function guestIn(barberId, id, extra = {}) {
  n += 1;
  const agent = request.agent(app);
  const { body } = await agent.post("/api/queue/join").send({ barberId, serviceId: serviceOf(barberId), type: "walk_in", name: "Guest", phone: `0111${String(n).padStart(7, "0")}`, ...extra });
  assert.equal((await agent.post("/api/push/subscribe").send({ subscription: sub(id), lang: "en" })).status, 201);
  return { agent, id: body.id };
}
const titles = (id) => sent.filter((m) => m.to.endsWith(`/${id}`)).map((m) => m.title);

describe("turn notifications", () => {
  test("welcome, almost your turn, your turn: each once", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    for (let i = 0; i < 2; i++) await owner.post("/api/queue/walk-in").send({ barberId: 4 });
    const me = await guestIn(4, "a"); // chair, one waiting, then me
    assert.deepEqual(titles("a"), ["All set"]);
    const next = async () => owner.post("/api/queue/next").send({ barberId: 4, currentId: (await owner.get("/api/queue")).body.barbers.find((b) => b.id === 4).queue[0].id });
    await next();
    assert.deepEqual(titles("a").slice(1), ["Almost your turn. Are you coming?"]);
    const ask = sent.at(-1);
    assert.equal(ask.ticketId, me.id);
    assert.equal(ask.url, `/my-turn/${me.id}`);
    assert.match(ask.body, /Ramy Lotfy/);
    await owner.get("/api/queue");
    await sweep([4]);
    await me.agent.post("/api/queue/confirm").send({ ticketId: me.id });
    await next();
    assert.deepEqual(titles("a").slice(2), ["It's your turn"]);
  });

  test("someone leaving moves the next person up and tells them", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    await owner.post("/api/queue/walk-in").send({ barberId: 4 });
    const first = await guestIn(4, "first");
    await guestIn(4, "second", { atShop: true });
    sent = [];
    await first.agent.post("/api/queue/leave").send({ ticketId: first.id });
    assert.deepEqual(titles("second"), ["Almost your turn"]); // at the shop: told, not asked
    assert.deepEqual(titles("first"), []);
  });

  test("no answer: told about moving back, then about losing the turn", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    for (let i = 0; i < 3; i++) await owner.post("/api/queue/walk-in").send({ barberId: 4 });
    const g = await guestIn(4, "slow");
    sent = [];
    await pool.query("UPDATE queue_entries SET joined_at = now() - interval '1 hour', confirm_requested_at = now() - interval '11 minutes' WHERE id = $1", [g.id]);
    await sweep([4]);
    assert.deepEqual(titles("slow"), ["You moved to the back"]);
    await pool.query("UPDATE queue_entries SET joined_at = now() - interval '1 hour', confirm_requested_at = now() - interval '11 minutes' WHERE id = $1", [g.id]);
    await sweep([4]);
    assert.deepEqual(titles("slow"), ["You moved to the back", "You missed your turn"]);
  });

  test("a dead phone is forgotten, and a failing push service never blocks the barber", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    await guestIn(4, "gone");
    transport.send = async () => { throw Object.assign(new Error("gone"), { statusCode: 410 }); };
    assert.equal((await owner.post("/api/queue/next").send({ barberId: 4, currentId: null })).status, 200);
    assert.equal((await pool.query("SELECT 1 FROM push_subscriptions")).rowCount, 0);
  });

  test("only real push services are accepted, and only from customers", async () => {
    for (const ok of ["https://fcm.googleapis.com/x", "https://web.push.apple.com/x", "https://updates.push.services.mozilla.com/x", "https://wns2-by3p.notify.windows.com/x"]) assert.ok(isPushEndpoint(ok), ok);
    for (const bad of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://fcm.googleapis.com.evil.com/x", "https://evilpush.apple.com/x", "https://fcm.googleapis.com:8080/x", "https://169.254.169.254/", null]) assert.ok(!isPushEndpoint(bad), String(bad));
    const customer = await loginAs(CUSTOMER);
    assert.equal((await customer.post("/api/push/subscribe").send({ subscription: { ...sub("x"), endpoint: "https://10.0.0.1/x" } })).status, 400);
    assert.equal((await request(app).post("/api/push/subscribe").send({ subscription: sub("x") })).status, 401);
    const owner = await loginAs(OWNER_SHOP2);
    assert.equal((await owner.post("/api/push/subscribe").send({ subscription: sub("x") })).status, 403);
  });

  test("the key stays the same between restarts and the private half is never sent", async () => {
    const one = (await request(app).get("/api/push/key")).body;
    forgetKeys();
    assert.deepEqual((await request(app).get("/api/push/key")).body, one);
    assert.deepEqual(Object.keys(one), ["publicKey"]);
  });
});

describe("home screen icon", () => {
  test("opens the same guest's turn, and is not a session by itself", async () => {
    const g = await guestIn(4, "iphone");
    const { token } = (await g.agent.get("/api/auth/handoff")).body;
    const m = await request(app).get(`/api/manifest?t=${token}`);
    assert.equal(m.body.start_url ?? JSON.parse(m.text).start_url, `/open?t=${token}`);
    const icon = request.agent(app);
    assert.equal((await icon.post("/api/auth/handoff").send({ token })).status, 200);
    assert.equal((await icon.get("/api/me")).body.activeTickets[0].id, g.id);
    assert.equal((await request(app).get("/api/me").set("Cookie", `dorak_session=${token}`)).status, 401);
    assert.equal((await request(app).post("/api/auth/handoff").send({ token: "nonsense" })).status, 410);
  });

  test("never hands over a real account", async () => {
    const customer = await loginAs(CUSTOMER);
    assert.equal((await customer.get("/api/auth/handoff")).body.token, null);
  });

  test("the static and served install details match", () => {
    assert.deepEqual(JSON.parse(fs.readFileSync(new URL("../../public/manifest.webmanifest", import.meta.url), "utf8")), manifest);
  });
});

describe("priority while archived", () => {
  test("the server refuses it, and regular joining still works", async () => {
    FEATURES.priority = false;
    try {
      const customer = await loginAs(CUSTOMER);
      const body = { barberId: 4, serviceId: serviceOf(4), acceptFee: true };
      assert.equal((await customer.post("/api/queue/join").send({ ...body, type: "priority" })).status, 400);
      assert.equal((await customer.post("/api/queue/join").send({ ...body, type: "walk_in" })).status, 201);
    } finally {
      FEATURES.priority = true;
    }
  });
});
