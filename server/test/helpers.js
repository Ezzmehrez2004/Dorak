import bcrypt from "bcryptjs";
import request from "supertest";
import { setupDatabase } from "../db/setup.js";
import { OWNER_PASSWORDS } from "../db/seed.js";
import { createApp } from "../src/app.js";
import { pool } from "../src/db.js";

export const app = createApp();
export { pool };
export const PASSWORD = "demo1234";

// Fresh schema and demo data before each test, so tests don't depend on each other.
export const resetDb = () => setupDatabase();

// A supertest agent keeps cookies between requests, like a browser.
// Owners have their own passwords (shop name + 123); everyone else uses PASSWORD.
export async function loginAs(phone, password = OWNER_PASSWORDS[phone] ?? PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ phone, password });
  if (res.status !== 200) throw new Error(`login ${phone} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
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
