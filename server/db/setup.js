/*
 * npm run db:seed  -> drop Dorak's tables, then apply every migration in
 *                     netlify/database/migrations (tables, then demo data).
 * The same files are applied by Netlify on deploy, so local and hosted
 * databases match.
 * WARNING: drops existing tables. Use only on a development or test database.
 */
import fs from "node:fs/promises";
import { pool, withTransaction } from "../src/db.js";

const MIGRATIONS = new URL("../../netlify/database/migrations/", import.meta.url);
const TABLES = "queue_events, reviews, queue_entries, services, barbers, phone_verifications, users, shops";

export async function setupDatabase() {
  const files = (await fs.readdir(MIGRATIONS)).filter((f) => f.endsWith(".sql")).sort();
  await withTransaction(async (client) => {
    await client.query(`DROP TABLE IF EXISTS ${TABLES} CASCADE`);
    for (const file of files) await client.query(await fs.readFile(new URL(file, MIGRATIONS), "utf8"));
  });
  return files;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  setupDatabase()
    .then((files) => console.log(`Database rebuilt from ${files.length} migrations: ${files.join(", ")}`))
    .catch((err) => {
      console.error("Database setup failed:", err.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
