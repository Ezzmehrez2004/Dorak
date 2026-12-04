/*
 * PostgreSQL connection pool. Every query in the app goes through
 * pool.query(text, values) or a transaction client with $1, $2...
 * placeholders: values are never pasted into SQL text.
 */
import pg from "pg";
import { config } from "./config.js";
import { log } from "./logger.js";

// Return BIGINT/COUNT(*) as JS numbers (our counts are small).
pg.types.setTypeParser(20, (value) => Number(value));

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
  max: 10,
});

pool.on("error", (err) => log.error("Idle database client error", { error: err.message }));

/*
 * Run `work(client)` inside a transaction. Commits if it resolves, rolls
 * back if it throws, and always releases the client.
 */
export async function withTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
