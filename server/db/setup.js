/*
 * npm run db:seed  -> DEVELOPMENT ONLY: drop Dorak's tables, then apply
 *                     every migration in netlify/database/migrations
 *                     (tables, then demo data) through db/migrate.js.
 * The same files are applied on deploy, so local and hosted databases match.
 * WARNING: drops existing tables. Never run it against a live site.
 */
import { pool } from "../src/db.js";
import { migrate } from "./migrate.js";

const TABLES = "app_settings, push_subscriptions, queue_events, reviews, queue_entries, services, barbers, phone_verifications, users, shops, schema_migrations";

export async function setupDatabase() {
  await pool.query(`DROP TABLE IF EXISTS ${TABLES} CASCADE`);
  return migrate();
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
