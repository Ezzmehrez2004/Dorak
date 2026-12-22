// Starts the API on an ordinary computer or server (the live site uses worker/index.js), with the background timer for the fair-queue rules.
import { nodeDriver } from "../db/node-driver.js";
import { migrate } from "../db/schema.js";
import { createApp } from "./app.js";
import { config } from "./config.js";
import { connect } from "./db.js";
import { log } from "./logger.js";
import { sweep } from "./services/rules.js";

connect(nodeDriver(config.databaseFile));
await migrate();

const app = createApp();
const server = app.listen(config.port, () => {
  log.info("Dorak API listening", { port: config.port, env: config.env, smsMode: config.smsMode });
});

// The rules also run before every queue read; this timer covers quiet periods.
let running = false;
const timer = setInterval(async () => {
  if (running) return;
  running = true;
  try {
    await sweep();
  } catch (err) {
    log.error("Background rules sweep failed", { error: err.message });
  } finally {
    running = false;
  }
}, config.rulesIntervalMs);

function shutdown(signal) {
  log.info("Shutting down", { signal });
  clearInterval(timer);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
