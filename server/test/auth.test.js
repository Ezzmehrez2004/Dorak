import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import request from "supertest";
import { app, CUSTOMER, loginAs, OWNER_SHOP1, PASSWORD, pool, resetDb } from "./helpers.js";

beforeEach(resetDb);
after(() => pool.end());

const signup = { name: "Laila Samir", phone: "01122334455", password: "secret123", confirmPassword: "secret123", acceptRules: true };

describe("sign-up with SMS code", () => {
  test("register, verify the code, and get logged in", async () => {
    const agent = request.agent(app);
    const reg = await agent.post("/api/auth/register").send(signup);
    assert.equal(reg.status, 201);
    assert.match(reg.body.demoCode, /^\d{6}$/);
    assert.equal(reg.body.phoneMasked, "011 •••• 4455");

    const verify = await agent.post("/api/auth/verify").send({ pendingId: reg.body.pendingId, code: reg.body.demoCode });
    assert.equal(verify.status, 201);
    assert.equal(verify.body.role, "customer");
    assert.equal(verify.body.shop, null);

    const me = await agent.get("/api/me");
    assert.equal(me.status, 200);
    assert.equal(me.body.user.phone, "01122334455");
    assert.deepEqual(me.body.activeTickets, []);
  });

  test("password and code are stored hashed, never in plain text", async () => {
    const reg = await request(app).post("/api/auth/register").send(signup);
    const pending = await pool.query("SELECT password_hash, code_hash FROM phone_verifications WHERE id = $1", [reg.body.pendingId]);
    assert.match(pending.rows[0].password_hash, /^\$2[ab]\$/); // bcrypt
    assert.notEqual(pending.rows[0].code_hash, reg.body.demoCode);
    assert.ok(!pending.rows[0].password_hash.includes(signup.password));
  });

  test("invalid details answer 400 with a message per field", async () => {
    const res = await request(app).post("/api/auth/register").send({ name: "", phone: "123", password: "short", confirmPassword: "x" });
    assert.equal(res.status, 400);
    assert.deepEqual(Object.keys(res.body.error.fields).sort(), ["acceptRules", "confirmPassword", "name", "password", "phone"]);
  });

  test("an existing number is refused with 409", async () => {
    const res = await request(app).post("/api/auth/register").send({ ...signup, phone: CUSTOMER });
    assert.equal(res.status, 409);
    assert.ok(res.body.error.fields.phone);
  });

  test("wrong codes count down, then lock until a new code is sent", async () => {
    const agent = request.agent(app);
    const reg = await agent.post("/api/auth/register").send(signup);
    const wrong = reg.body.demoCode === "000000" ? "111111" : "000000";
    for (let left = 4; left >= 0; left--) {
      const res = await agent.post("/api/auth/verify").send({ pendingId: reg.body.pendingId, code: wrong });
      assert.equal(res.status, 400);
      assert.match(res.body.error.fields.code, left > 0 ? new RegExp(`${left} tr`) : /Too many tries/);
    }
    const locked = await agent.post("/api/auth/verify").send({ pendingId: reg.body.pendingId, code: reg.body.demoCode });
    assert.equal(locked.status, 429);
    const users = await pool.query("SELECT 1 FROM users WHERE phone = $1", [signup.phone]);
    assert.equal(users.rowCount, 0);
  });

  test("resending too soon answers 429", async () => {
    const reg = await request(app).post("/api/auth/register").send(signup);
    const res = await request(app).post("/api/auth/resend-code").send({ pendingId: reg.body.pendingId });
    assert.equal(res.status, 429);
  });

  test("an expired code answers 410", async () => {
    const reg = await request(app).post("/api/auth/register").send(signup);
    await pool.query("UPDATE phone_verifications SET sent_at = now() - interval '20 minutes', expires_at = now() - interval '10 minutes'");
    const res = await request(app).post("/api/auth/verify").send({ pendingId: reg.body.pendingId, code: reg.body.demoCode });
    assert.equal(res.status, 410);
  });
});

describe("login and sessions", () => {
  test("login sets an httpOnly session cookie", async () => {
    const res = await request(app).post("/api/auth/login").send({ phone: CUSTOMER, password: "demo1234" });
    assert.equal(res.status, 200);
    const cookie = res.headers["set-cookie"][0];
    assert.match(cookie, /^dorak_session=/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.equal(res.body.passwordHash, undefined);
    assert.equal(res.body.password_hash, undefined);
  });

  test("wrong password and unknown number get the same 401 message", async () => {
    const a = await request(app).post("/api/auth/login").send({ phone: CUSTOMER, password: "wrongpass1" });
    const b = await request(app).post("/api/auth/login").send({ phone: "01099999999", password: "wrongpass1" });
    assert.equal(a.status, 401);
    assert.equal(b.status, 401);
    assert.equal(a.body.error.message, b.body.error.message);
  });

  test("protected endpoints answer 401 without a session", async () => {
    for (const path of ["/api/me", "/api/ticket?id=1", "/api/queue"]) {
      assert.equal((await request(app).get(path)).status, 401, path);
    }
  });

  test("a forged or tampered cookie is treated as logged out", async () => {
    const res = await request(app).get("/api/me").set("Cookie", "dorak_session=eyJhbGciOiJub25lIn0.eyJzdWIiOiIzIn0.");
    assert.equal(res.status, 401);
  });

  test("logout ends the session", async () => {
    const agent = await loginAs(CUSTOMER);
    assert.equal((await agent.get("/api/me")).status, 200);
    await agent.post("/api/auth/logout").send({});
    assert.equal((await agent.get("/api/me")).status, 401);
  });

  test("logging in properly never locks the shop out; wrong passwords do", async () => {
    await pool.query("DELETE FROM rate_limits");
    const login = (password) => request(app).post("/api/auth/login").set("X-Test-Limits", "1").send({ phone: CUSTOMER, password });
    for (let i = 0; i < 15; i++) assert.equal((await login(PASSWORD)).status, 200);
    for (let i = 0; i < 10; i++) assert.equal((await login("wrong-password1")).status, 401);
    assert.equal((await login(PASSWORD)).status, 429);
    await pool.query("DELETE FROM rate_limits");
  });

  test("login takes Arabic digits and +20", async () => {
    for (const [phone, password] of [["٠١٠٠٠٠٠٠٠٠١", "demo١٢٣٤"], ["+20 100 000 0001", PASSWORD], ["00201000000001", PASSWORD]]) {
      assert.equal((await request(app).post("/api/auth/login").send({ phone, password })).status, 200, phone);
    }
  });

  test("owner accounts get their shop, without customer data", async () => {
    const agent = await loginAs(OWNER_SHOP1);
    const me = await agent.get("/api/me");
    assert.equal(me.body.user.role, "owner");
    assert.equal(me.body.user.shop.name, "Salon El Ostaz");
    assert.equal(me.body.activeTickets, undefined);
  });
});
