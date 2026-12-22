import bcrypt from "bcryptjs";
import request from "supertest";
import { nodeDriver } from "../db/node-driver.js";
import { setupDatabase } from "../db/setup.js";
import { OWNER_PASSWORDS } from "../db/seed.js";
import { createApp } from "../src/app.js";
import { connect, pool as db, SQL_NOW } from "../src/db.js";

connect(nodeDriver());
await setupDatabase({ rounds: 4 });
export const app = createApp();

/*
 * The tests were written for PostgreSQL and are kept word for word, so they
 * hold this version to the same promises. This puts the few PostgreSQL
 * phrases they use into SQLite's words; the site itself never needs it.
 */
const UNIT = { second: 1000, minute: 60000, hour: 3600000, day: 86400000 };
const translate = (sql) =>
  sql
    .replace(/interval '(\d+) (second|minute|hour|day)s?'/g, (_, n, unit) => n * UNIT[unit])
    .replace(/make_interval\(mins => (\$\d+)\)/g, "($1 * 60000)")
    .replace(/now\(\)/g, SQL_NOW)
    .replace(/days_off = '\{\}'/g, "days_off = '[]'");
export const pool = {
  async query(sql, values) {
    if (values || !sql.includes(";")) return db.query(translate(sql), values);
    return db.script(translate(sql));
  },
  end: async () => {},
};
export const PASSWORD = "demo1234";

// Fresh schema and demo data before each test, so tests don't depend on each other.
// Shops never close, so the tests pass at any hour; hours have their own tests.
export async function resetDb() {
  await setupDatabase({ rounds: 4 });
  await pool.query("UPDATE shops SET opens_min = 0, closes_min = 1440, days_off = '{}'");
}

// A supertest agent keeps cookies between requests, like a browser.
// Owners have their own passwords (shop name + 123); everyone else uses PASSWORD.
export async function loginAs(phone, password = OWNER_PASSWORDS[phone] ?? PASSWORD, target = app) {
  const agent = request.agent(target);
  const res = await agent.post("/api/auth/login").send({ phone, password });
  if (res.status !== 200) throw new Error(`login ${phone} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}

/*
 * For many requests at once. supertest closes the server it starts for `app`
 * after the first answer, cutting off the rest; one that's already listening stays up.
 */
export async function withServer(fn) {
  const server = app.listen(0);
  try {
    return await fn(server);
  } finally {
    server.close();
  }
}

let extra = 0;
// Creates another customer account directly in the database and logs in.
export async function newCustomer(name = "Test Customer") {
  extra += 1;
  const phone = `0155${String(Date.now() % 10000).padStart(4, "0")}${String(extra).padStart(3, "0")}`;
  await pool.query("INSERT INTO users (role, name, phone, password_hash) VALUES ('customer', $1, $2, $3)", [
    name,
    phone,
    await bcrypt.hash(PASSWORD, 4),
  ]);
  return loginAs(phone);
}

export const CUSTOMER = "01000000001"; // Demo Customer
export const STRIKED = "01000000002"; // Nour Hany: 2 no-shows
export const OWNER_SHOP1 = "01000000011"; // Salon El Ostaz: barbers 1, 2
export const OWNER_SHOP2 = "01000000012"; // Gentlemen's Corner: barbers 3, 4
// Barber 4 (Ramy Lotfy) and 7 (Youssef Nader) start with empty queues.
// Barber 3 (Mido Saber) starts with priority full. Service ids: (barber - 1) * 3 + 1..3
export const serviceOf = (barberId, t = 0) => (barberId - 1) * 3 + t + 1;
