/*
 * npm run db:seed -> DEVELOPMENT ONLY: wipes the local database file and
 * fills it with the demo data in seed.js.
 */
import { config } from "../src/config.js";
import { connect, withTransaction } from "../src/db.js";
import { nodeDriver } from "./node-driver.js";
import { migrate, wipe } from "./schema.js";
import { seed } from "./seed.js";

export async function setupDatabase({ rounds } = {}) {
  await migrate();
  await withTransaction(async (client) => {
    await wipe(client);
    await seed(client, Date.now(), { rounds });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  connect(nodeDriver(config.databaseFile));
  await setupDatabase();
  console.log(`Demo data loaded into ${config.databaseFile}`);
}
