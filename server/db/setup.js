/*
 * npm run db:setup   -> (re)create every table from schema.sql
 * npm run db:seed    -> same, then load the demo data
 * WARNING: drops existing tables. Use only on a development or demo database.
 */
import fs from "node:fs/promises";
import { pool, withTransaction } from "../src/db.js";
import { seed } from "./seed.js";

export async function setupDatabase({ withSeed = false } = {}) {
  const schema = await fs.readFile(new URL("./schema.sql", import.meta.url), "utf8");
  await withTransaction(async (client) => {
    await client.query(schema);
    if (withSeed) await seed(client);
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const withSeed = process.argv.includes("--seed");
  setupDatabase({ withSeed })
    .then(() => console.log(withSeed ? "Database created and demo data loaded." : "Database tables created."))
    .catch((err) => {
      console.error("Database setup failed:", err.message);
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
