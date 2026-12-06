import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import request from "supertest";
import { app, pool } from "./helpers.js";

after(() => pool.end());

describe("HTTP hardening", () => {
  test("security headers are set and the framework is not advertised", async () => {
    const res = await request(app).get("/api/health");
    assert.equal(res.status, 200);
    assert.equal(res.headers["x-powered-by"], undefined);
    assert.equal(res.headers["x-content-type-options"], "nosniff");
    assert.ok(res.headers["content-security-policy"]);
    assert.ok(res.headers["x-request-id"]);
  });

  test("POST bodies must be JSON (blocks cross-site form posts)", async () => {
    const res = await request(app).post("/api/auth/login").type("form").send("phone=01000000001&password=demo1234");
    assert.equal(res.status, 415);
  });

  test("malformed JSON answers 400 without a stack trace", async () => {
    const res = await request(app).post("/api/auth/login").set("Content-Type", "application/json").send("{bad json");
    assert.equal(res.status, 400);
    assert.equal(res.body.error.message, "The request body is not valid JSON.");
    assert.ok(!JSON.stringify(res.body).includes("at "));
  });

  test("oversized bodies are refused", async () => {
    const res = await request(app).post("/api/auth/login").send({ phone: "x".repeat(20000) });
    assert.equal(res.status, 413);
  });

  test("SQL in inputs is treated as data", async () => {
    const res = await request(app).post("/api/auth/login").send({ phone: "' OR 1=1 --", password: "x" });
    assert.equal(res.status, 400);
    const res2 = await request(app).post("/api/auth/login").send({ phone: "01000000001", password: "' OR '1'='1" });
    assert.equal(res2.status, 401);
  });

  test("unknown endpoints answer 404 JSON", async () => {
    const res = await request(app).get("/api/nope");
    assert.equal(res.status, 404);
    assert.match(res.body.error.message, /Unknown endpoint/);
  });

  test("CORS allows the configured frontend and refuses other sites", async () => {
    const ok = await request(app).options("/api/auth/login").set("Origin", "http://localhost:5173").set("Access-Control-Request-Method", "POST");
    assert.equal(ok.headers["access-control-allow-origin"], "http://localhost:5173");
    assert.equal(ok.headers["access-control-allow-credentials"], "true");
    const bad = await request(app).options("/api/auth/login").set("Origin", "https://evil.example").set("Access-Control-Request-Method", "POST");
    assert.equal(bad.headers["access-control-allow-origin"], undefined);
  });
});
