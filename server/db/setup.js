/*
 * npm run db:seed  -> DEVELOPMENT ONLY: drop Dorak's tables, then apply
 *                     every migration in netlify/database/migrations
 *                     (tables, then demo data) through db/migrate.js.
 * The same files are applied on deploy, so local and hosted databases match.
 * WARNING: drops existing tables. Never run it against a live site.
 */
import bcrypt from "bcryptjs";
import { pool } from "../src/db.js";
import { migrate } from "./migrate.js";
import { OWNER_PASSWORDS } from "./seed.js";

const TABLES = "barber_photos, app_settings, push_subscriptions, queue_events, reviews, queue_entries, services, barbers, phone_verifications, users, shops, schema_migrations";

export async function setupDatabase() {
  await pool.query(`DROP TABLE IF EXISTS ${TABLES} CASCADE`);
  const files = await migrate();
  // The last migration makes the sample passwords private. On a developer
  // computer, put the known ones back.
  const hash = (p) => bcrypt.hash(p, 4);
  for (const [phone, password] of Object.entries(OWNER_PASSWORDS)) await pool.query("UPDATE users SET password_hash = $2 WHERE phone = $1", [phone, await hash(password)]);
  await pool.query("UPDATE users SET password_hash = $1 WHERE role = 'customer'", [await hash("demo1234")]);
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
