/*
 * npm run db:migrate : apply the migrations in netlify/database/migrations
 * that this database hasn't had yet, and record each one in
 * schema_migrations. Safe to run on every start: it never drops anything.
 * (npm run db:seed is the opposite: it wipes and rebuilds, for development.)
 */
import fs from "node:fs/promises";
import { pool, withTransaction } from "../src/db.js";

const MIGRATIONS = new URL("../../netlify/database/migrations/", import.meta.url);

export async function migrate() {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name        TEXT PRIMARY KEY,
    applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  const files = (await fs.readdir(MIGRATIONS)).filter((f) => f.endsWith(".sql")).sort();
  const applied = [];
  for (const file of files) {
    const name = file.replace(/\.sql$/, "");
    const done = await withTransaction(async (client) => {
      // Lock so two instances starting together can't both apply it.
      await client.query("LOCK TABLE schema_migrations IN EXCLUSIVE MODE");
      const { rowCount } = await client.query("SELECT 1 FROM schema_migrations WHERE name = $1", [name]);
      if (rowCount) return false;
      await client.query(await fs.readFile(new URL(file, MIGRATIONS), "utf8"));
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
      return true;
    });
    if (done) applied.push(name);
  }
  return applied;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  migrate()
    .then((applied) => console.log(applied.length ? `Applied migrations: ${applied.join(", ")}` : "Database is up to date."))
    .catch((err) => {
      console.error("Migration failed:", err.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
