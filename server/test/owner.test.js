// Opening hours, breaks, the PIN-locked owner area, photos, numbers, the usual.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { OWNER_PASSWORDS } from "../db/seed.js";
import { shopState, validateHours } from "../../shared/hours.js";
import { chairTime } from "../../shared/queue.js";
import { FEATURES } from "../../shared/rules.js";
import { app, CUSTOMER, loginAs, OWNER_SHOP1, OWNER_SHOP2, pool, resetDb, serviceOf, withServer } from "./helpers.js";

const was = { ...FEATURES };
before(() => Object.assign(FEATURES, { priority: false, push: false, autoMoveBack: false }));
beforeEach(resetDb);
after(() => { Object.assign(FEATURES, was); return pool.end(); });

const PW = OWNER_PASSWORDS[OWNER_SHOP2];
let n = 0;
const guest = () => request.agent(app);
const join = (who, extra = {}) => who.post("/api/queue/join").send({ barberId: 4, serviceId: serviceOf(4), type: "walk_in", name: "Omar", phone: `0112${String(++n).padStart(7, "0")}`, ...extra });
const barber = async (id = 4) => (await request(app).get(`/api/barber?id=${id}`)).body;
const ownerIn = async (phone = OWNER_SHOP2) => {
  const o = await loginAs(phone);
  assert.equal((await o.post("/api/manage/pin").send({ password: OWNER_PASSWORDS[phone], pin: "4821" })).status, 200);
  return o;
};
// Cairo is UTC+2 in winter. 4 Jan 2026 is a Sunday.
const cairo = (day, h, m = 0) => Date.UTC(2026, 0, 4 + day, h - 2, m);

describe("opening hours", () => {
  const late = { opensMin: 780, closesMin: 1500, daysOff: [1] }; // 1 pm to 1 am, Mondays off
  test("past midnight, days off, and next opening", () => {
    assert.equal(shopState(late, cairo(0, 12, 59)).open, false);
    assert.equal(shopState(late, cairo(0, 13)).open, true);
    const midnight = shopState(late, cairo(1, 0, 30)); // Monday 00:30, still Sunday's shift
    assert.equal(midnight.open, true);
    assert.equal(midnight.closesIn, 30);
    const monday = shopState(late, cairo(1, 15));
    assert.deepEqual([monday.open, monday.opensInDays, monday.opensAt], [false, 1, 780]);
    assert.equal(shopState(late, cairo(2, 0, 30)).open, false, "Monday's night never happened");
    assert.equal(shopState(late, cairo(0, 11, 30)).door, true, "people wait at the door");
    assert.equal(shopState(late, cairo(0, 9)).door, false);
  });
  test("open around the clock never closes at midnight", () => {
    const always = { opensMin: 0, closesMin: 1440, daysOff: [] };
    for (const h of [0, 5, 12, 23]) assert.equal(shopState(always, cairo(2, h)).open, true);
  });
  test("Cairo's summer clock is used", () => {
    assert.equal(shopState({ opensMin: 780, closesMin: 1500, daysOff: [] }, Date.UTC(2026, 6, 5, 10)).open, true); // 13:00 at UTC+3
  });
  test("bad hours are refused", () => {
    for (const bad of [{ opensMin: 600, closesMin: 600, daysOff: [] }, { opensMin: 601, closesMin: 900, daysOff: [] }, { opensMin: 600, closesMin: 2100, daysOff: [] }, { opensMin: 600, closesMin: 900, daysOff: [0, 1, 2, 3, 4, 5, 6] }, { opensMin: 600, closesMin: 900, daysOff: [7] }, {}]) assert.ok(validateHours(bad));
  });
  test("nobody joins a closed shop from the web, but the owner still can add", async () => {
    // Open for 15 minutes, 12 hours from now: closed now, whatever the time.
    const { minute } = await import("../../shared/hours.js").then((m) => m.cairoNow());
    const opens = Math.floor(((minute + 720) % 1440) / 15) * 15;
    await pool.query("UPDATE shops SET opens_min = $1, closes_min = $1 + 15", [opens]);
    const res = await join(guest());
    assert.equal(res.status, 409);
    assert.match(res.body.error.message, /closed/);
    assert.equal((await barber()).shop.open, false);
    assert.equal((await join(guest(), { source: "qr" })).status, 409);
    assert.equal((await (await loginAs(OWNER_SHOP2)).post("/api/queue/walk-in").send({ barberId: 4 })).status, 201);
  });
});

describe("breaks", () => {
  test("the clock stops mid-haircut and carries on after", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    await owner.post("/api/queue/walk-in").send({ barberId: 4 });
    const { rows } = await pool.query("SELECT id FROM queue_entries WHERE barber_id = 4 AND status = 'in_chair'");
    await pool.query("UPDATE queue_entries SET started_at = now() - interval '30 minutes' WHERE id = $1", [rows[0].id]);
    assert.equal((await owner.post("/api/queue/break").send({ barberId: 4, minutes: 20 })).status, 200);
    await pool.query("UPDATE barbers SET break_started_at = now() - interval '20 minutes' WHERE id = 4");
    const during = (await owner.get("/api/queue")).body.barbers.find((b) => b.id === 4);
    assert.ok(during.onBreak);
    assert.ok(Math.abs(during.queue[0].workedMs - 10 * 60000) < 3000);
    assert.equal((await owner.post("/api/queue/resume").send({ barberId: 4 })).status, 200);
    const back = (await owner.get("/api/queue")).body.barbers.find((b) => b.id === 4);
    assert.equal(back.onBreak, null);
    assert.ok(Math.abs(back.queue[0].workedMs - 10 * 60000) < 3000, "still 10 minutes of work");
  });
  test("the break is added to everyone's wait, and an empty chair isn't free", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    assert.equal((await barber()).waitMinutes, 0);
    await owner.post("/api/queue/break").send({ barberId: 4, minutes: 30 });
    assert.equal((await barber()).waitMinutes, 30);
    assert.equal((await join(guest())).status, 201);
    const b = await barber();
    assert.equal(b.queue[0].waitMinutes, 30);
    assert.ok(b.waitMinutes > 30);
    assert.ok(b.onBreak.until);
  });
  test("tapping again changes the end, not the start; open-ended works; Next ends it", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    await owner.post("/api/queue/break").send({ barberId: 4, minutes: 10 });
    const one = (await barber()).onBreak;
    await owner.post("/api/queue/break").send({ barberId: 4 });
    const two = (await barber()).onBreak;
    assert.equal(two.since, one.since);
    assert.equal(two.until, null);
    await join(guest());
    assert.equal((await owner.post("/api/queue/next").send({ barberId: 4, currentId: null })).status, 200);
    assert.equal((await barber()).onBreak, null);
  });
  test("a break is not a forgotten Next, and is dropped after a night", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    await owner.post("/api/queue/walk-in").send({ barberId: 4 });
    await pool.query("UPDATE queue_entries SET started_at = now() - interval '3 hours' WHERE barber_id = 4 AND status = 'in_chair'");
    await pool.query("UPDATE barbers SET break_started_at = now() - interval '170 minutes' WHERE id = 4");
    assert.equal((await barber()).stale, false);
    await pool.query("UPDATE queue_entries SET status = 'cancelled', finished_at = now() WHERE barber_id = 4 AND status = 'in_chair'");
    await pool.query("UPDATE barbers SET break_started_at = now() - interval '9 hours' WHERE id = 4");
    assert.equal((await barber()).onBreak, null);
  });
  test("only this shop, only sensible lengths", async () => {
    const [owner, other, customer] = await Promise.all([OWNER_SHOP2, OWNER_SHOP1, CUSTOMER].map((p) => loginAs(p)));
    for (const minutes of [0, -5, 4, 999, "20", 7.5]) assert.equal((await owner.post("/api/queue/break").send({ barberId: 4, minutes })).status, 400, String(minutes));
    for (const path of ["break", "resume"]) {
      assert.ok([403, 404].includes((await other.post(`/api/queue/${path}`).send({ barberId: 4 })).status));
      assert.equal((await customer.post(`/api/queue/${path}`).send({ barberId: 4 })).status, 403);
    }
  });
  test("a break started before this customer sat down only counts from when they sat", () => {
    const e = { startedAt: 1000, breakStartedAt: 500, pausedMs: 0 };
    assert.equal(chairTime(e, 9000), 0);
  });
});

describe("the PIN", () => {
  test("needs the shop password to set, and guards everything", async () => {
    const owner = await loginAs(OWNER_SHOP2);
    assert.deepEqual((await owner.get("/api/manage/state")).body, { hasPin: false, unlocked: false });
    assert.equal((await owner.get("/api/manage/stats")).status, 423);
    assert.equal((await owner.post("/api/manage/pin").send({ password: "nope", pin: "4821" })).status, 400);
    assert.equal((await owner.post("/api/manage/pin").send({ password: PW, pin: "48a1" })).status, 400);
    assert.equal((await owner.post("/api/manage/pin").send({ password: PW, pin: "4821" })).status, 200);
    assert.equal((await owner.get("/api/manage/stats")).status, 200);
    await owner.post("/api/manage/lock").send({});
    for (const p of ["stats", "shop"]) assert.equal((await owner.get(`/api/manage/${p}`)).status, 423);
    for (const p of ["hours", "address", "barber", "barber/remove", "service", "service/remove", "photo", "photo/remove", "password"]) assert.equal((await owner.post(`/api/manage/${p}`).send({})).status, 423, p);
    assert.equal((await owner.post("/api/manage/unlock").send({ pin: "4821" })).status, 200);
    assert.equal((await owner.get("/api/manage/shop")).status, 200);
    assert.equal((await (await loginAs(CUSTOMER)).get("/api/manage/state")).status, 403);
    assert.equal((await request(app).get("/api/manage/state")).status, 401);
  });
  test("five wrong tries lock it, even sent all at once, and even for the right PIN", async () => {
    const owner = await ownerIn();
    await owner.post("/api/manage/lock").send({});
    const all = await withServer(async (server) => {
      const phone = await loginAs(OWNER_SHOP2, PW, server);
      return Promise.all(Array.from({ length: 12 }, () => phone.post("/api/manage/unlock").send({ pin: "0000" })));
    });
    assert.equal(all.filter((r) => r.status === 400).length, 5);
    assert.equal(all.filter((r) => r.status === 429).length, 7);
    assert.equal((await owner.post("/api/manage/unlock").send({ pin: "4821" })).status, 429);
    assert.equal((await owner.get("/api/queue")).status, 200, "the queue keeps working");
    await pool.query("UPDATE users SET pin_locked_until = now() - interval '1 second' WHERE phone = $1", [OWNER_SHOP2]);
    assert.equal((await owner.post("/api/manage/unlock").send({ pin: "4821" })).status, 200);
  });
  test("a new PIN closes the area on other phones; a new password logs them out", async () => {
    const owner = await ownerIn();
    const tablet = await loginAs(OWNER_SHOP2);
    await tablet.post("/api/manage/unlock").send({ pin: "4821" });
    await owner.post("/api/manage/pin").send({ password: PW, pin: "777777" });
    assert.equal((await tablet.get("/api/manage/shop")).status, 423);
    assert.equal((await owner.post("/api/manage/password").send({ password: PW, next: "short" })).status, 400);
    assert.equal((await owner.post("/api/manage/password").send({ password: PW, next: "better4567" })).status, 200);
    assert.equal((await owner.get("/api/queue")).status, 200);
    assert.equal((await tablet.get("/api/queue")).status, 401);
    await loginAs(OWNER_SHOP2, "better4567");
  });
  test("secrets never leave the server", async () => {
    const owner = await ownerIn();
    for (const p of ["/api/me", "/api/manage/state", "/api/manage/shop"]) assert.ok(!/\$2[ab]\$|pin_hash|password/.test(JSON.stringify((await owner.get(p)).body)), p);
  });
});

describe("shop settings", () => {
  test("hours and address reach customers", async () => {
    const owner = await ownerIn();
    assert.equal((await owner.post("/api/manage/hours").send({ opensMin: 600, closesMin: 1560, daysOff: [1] })).status, 200);
    assert.equal((await owner.post("/api/manage/address").send({ addressAr: "١٢ شارع النصر", address: "" })).status, 200);
    const { shop } = await barber();
    assert.deepEqual([shop.opensMin, shop.closesMin, shop.daysOff, shop.addressAr, shop.address], [600, 1560, [1], "١٢ شارع النصر", "١٢ شارع النصر"]);
    assert.equal((await owner.post("/api/manage/hours").send({ opensMin: "600", closesMin: 1560, daysOff: [] })).status, 400);
  });
  test("adding, changing and removing a barber", async () => {
    const owner = await ownerIn();
    const { id } = (await owner.post("/api/manage/barber").send({ nameAr: "سيد", specialtyAr: "دقن", years: 4 })).body;
    const added = await barber(id);
    assert.equal(added.nameAr, "سيد");
    assert.equal(added.services.length, 3, "starts with the shop's services");
    await owner.post("/api/manage/barber").send({ id, nameAr: "سيد علي", name: "Sayed", specialtyAr: "دقن", years: 5 });
    assert.equal((await barber(id)).name, "Sayed");
    assert.equal((await join(guest(), { barberId: id, serviceId: added.services[0].id })).status, 201);
    assert.equal((await owner.post("/api/manage/barber/remove").send({ id })).status, 409, "has a line");
    await pool.query("UPDATE queue_entries SET status = 'cancelled', finished_at = now() WHERE barber_id = $1", [id]);
    assert.equal((await owner.post("/api/manage/barber/remove").send({ id })).status, 200);
    assert.equal((await request(app).get(`/api/barber?id=${id}`)).status, 404);
    assert.equal((await join(guest(), { barberId: id, serviceId: added.services[0].id })).status, 404);
    assert.ok(!(await owner.get("/api/queue")).body.barbers.some((b) => b.id === id));
    assert.equal((await owner.post("/api/queue/walk-in").send({ barberId: id })).status >= 400, true);
  });
  test("services: change the price, replace one, keep at least one", async () => {
    const owner = await ownerIn();
    const [a, b, c] = (await barber()).services;
    const base = { barberId: 4, nameAr: "قص", name: a.name, duration: 30, price: 150 };
    assert.equal((await owner.post("/api/manage/service").send({ ...base, id: a.id })).status, 200);
    assert.equal((await barber()).services.find((s) => s.id === a.id).price, 150);
    assert.equal((await owner.post("/api/manage/service").send({ ...base, id: b.id })).status, 409, "same name");
    for (const bad of [{ price: -1 }, { price: "" }, { price: "abc" }, { duration: 2 }, { nameAr: " " }]) assert.equal((await owner.post("/api/manage/service").send({ ...base, id: a.id, ...bad })).status, 400, JSON.stringify(bad));
    for (const s of [a, b]) assert.equal((await owner.post("/api/manage/service/remove").send({ barberId: 4, id: s.id })).status, 200);
    assert.equal((await owner.post("/api/manage/service/remove").send({ barberId: 4, id: c.id })).status, 409);
    assert.equal((await owner.post("/api/manage/service").send(base)).status, 200, "a removed name can come back");
    assert.equal((await barber()).services.length, 2);
    assert.ok((await join(guest(), { serviceId: a.id })).status >= 400, "removed services can't be booked");
  });
  test("another shop can't touch any of it", async () => {
    const other = await ownerIn(OWNER_SHOP1);
    const s = serviceOf(4);
    for (const [p, body] of [["barber", { id: 4, nameAr: "x", specialtyAr: "x", years: 1 }], ["barber/remove", { id: 4 }], ["service", { barberId: 4, id: s, nameAr: "x", duration: 20, price: 1 }], ["service/remove", { barberId: 4, id: s }], ["photo", { barberId: 4, data: JPEG }]]) assert.equal((await other.post(`/api/manage/${p}`).send(body)).status, 404, p);
    // Their own barber with someone else's service.
    assert.equal((await other.post("/api/manage/service").send({ barberId: 1, id: s, nameAr: "x", duration: 20, price: 1 })).status, 404);
  });
});

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]).toString("base64");

describe("photos", () => {
  test("the owner posts, everyone sees, the owner removes", async () => {
    const owner = await ownerIn();
    const { id } = (await owner.post("/api/manage/photo").send({ barberId: 4, data: JPEG })).body;
    assert.deepEqual((await barber()).photos, [id]);
    const img = await request(app).get(`/api/photos/${id}`);
    assert.equal(img.headers["content-type"], "image/jpeg");
    assert.match(img.headers["cache-control"], /immutable/);
    assert.equal(img.headers["x-content-type-options"], "nosniff");
    const other = await ownerIn(OWNER_SHOP1);
    assert.equal((await other.post("/api/manage/photo/remove").send({ id })).status, 404);
    assert.equal((await owner.post("/api/manage/photo/remove").send({ id })).status, 200);
    assert.equal((await request(app).get(`/api/photos/${id}`)).status, 404);
  });
  test("only real photos, not too big, six at most", async () => {
    const owner = await ownerIn();
    for (const data of ["", Buffer.from("<svg onload=alert(1)>").toString("base64"), Buffer.from("<html>").toString("base64")]) assert.equal((await owner.post("/api/manage/photo").send({ barberId: 4, data })).status, 400);
    const big = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(620 * 1024)]).toString("base64");
    assert.equal((await owner.post("/api/manage/photo").send({ barberId: 4, data: big })).status, 413);
    assert.equal((await owner.post("/api/manage/photo").send({ barberId: 4, data: Buffer.alloc(900 * 1024).toString("base64") })).status, 413);
    const all = await withServer(async (server) => {
      const phone = await loginAs(OWNER_SHOP2, PW, server);
      await phone.post("/api/manage/unlock").send({ pin: "4821" });
      return Promise.all(Array.from({ length: 8 }, () => phone.post("/api/manage/photo").send({ barberId: 4, data: JPEG })));
    });
    assert.equal(all.filter((r) => r.status === 200).length, 6);
  });
  test("a stranger can't send big bodies anywhere", async () => {
    assert.equal((await request(app).post("/api/auth/login").send({ phone: "x".repeat(20000), password: "x" })).status, 413);
  });
});

describe("the numbers", () => {
  test("counts what happened, per barber and for the shop", async () => {
    const owner = await ownerIn();
    await pool.query("DELETE FROM reviews; DELETE FROM queue_events; DELETE FROM queue_entries");
    const add = async (barberId, status, { ago = 1, took = 30, waited = 10, source = "web", phone = null, paused = 0, auto = false } = {}) => {
      const came = `now() - interval '${ago} days'`;
      const seated = status === "served";
      const { rows } = await pool.query(
        `INSERT INTO queue_entries (barber_id, service_id, customer_name, phone, type, status, source, joined_at, started_at, finished_at, paused_ms)
         VALUES ($1, $2, 'X', $3, 'walk_in', $4, $5, ${came}, ${seated ? `${came} + interval '${waited} minutes'` : "NULL"}, ${came} + interval '${waited + took} minutes', $6) RETURNING id`,
        [barberId, serviceOf(barberId), phone, status, source, paused * 60000],
      );
      if (auto) await pool.query("INSERT INTO queue_events (entry_id, barber_id, action, actor, details) VALUES ($1, $2, 'served', 'system', '{\"reason\":\"day_end\"}')", [rows[0].id, barberId]);
    };
    await add(4, "served", { phone: "01200000001" });
    await add(4, "served", { phone: "01200000001", took: 50, paused: 10, waited: 20, source: "qr" });
    await add(4, "served", { source: "barber", took: 170, auto: true });
    await add(4, "no_show");
    await add(4, "cancelled");
    await add(3, "served", { phone: "01200000002" });
    await add(3, "served", { ago: 10 });
    await add(1, "served"); // another shop
    const { shop, barbers } = (await owner.get("/api/manage/stats?days=7")).body;
    const ramy = barbers.find((b) => b.id === 4);
    assert.deepEqual([ramy.joined, ramy.served, ramy.noShow, ramy.left], [5, 3, 1, 1]);
    assert.deepEqual(ramy.bySource, { web: 1, qr: 1, barber: 1 });
    assert.equal(ramy.cutMinutes, 35, "30 and 50 less a 10-minute break; the forgotten one is left out");
    assert.equal(ramy.waitMinutes, 15);
    assert.equal(ramy.hours.reduce((a, b) => a + b), 5);
    assert.deepEqual([shop.served, shop.previousServed, shop.known, shop.returning], [4, 1, 2, 1]);
    assert.ok(!JSON.stringify({ shop, barbers }).includes("0120000"), "no phone numbers");
    assert.equal((await owner.get("/api/manage/stats?days=30")).body.shop.served, 5);
    assert.equal((await owner.get("/api/manage/stats?days=drop")).body.days, 30);
  });
});

describe("the usual", () => {
  const finish = async (g, id) => pool.query("UPDATE queue_entries SET status = 'served', started_at = now(), finished_at = now() WHERE id = $1", [id]);
  test("book again after one visit, the usual after three, only on the same phone", async () => {
    const g = guest();
    const visit = async (t = 0) => {
      const r = await join(g, { phone: "01099988877", serviceId: serviceOf(4, t) });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      assert.equal((await g.get("/api/me")).body.usual, null, "not while in line");
      await finish(g, r.body.id);
    };
    await visit();
    let { usual } = (await g.get("/api/me")).body;
    assert.deepEqual([usual.isUsual, usual.barber.id, usual.service.id], [false, 4, serviceOf(4)]);
    await visit();
    await visit();
    await visit(1);
    ({ usual } = (await g.get("/api/me")).body);
    assert.deepEqual([usual.isUsual, usual.visits, usual.service.id], [true, 3, serviceOf(4)], "a one-off doesn't replace it");
    const stranger = guest();
    const r = await join(stranger, { phone: "01099988877" });
    await stranger.post("/api/queue/leave").send({ entryId: r.body.id });
    assert.equal((await stranger.get("/api/me")).body.usual, null, "typing a number shows nothing");
    await pool.query("UPDATE services SET active = FALSE WHERE id = $1", [serviceOf(4)]);
    assert.notEqual((await g.get("/api/me")).body.usual?.service.id, serviceOf(4));
  });
});
