import assert from "node:assert/strict";
import { test } from "node:test";
import { nodeDriver } from "../db/node-driver.js";
import { migrate, STEPS } from "../db/schema.js";
import { seed } from "../db/seed.js";
import { connect, pool, withTransaction } from "../src/db.js";

test("a site already online is upgraded with every event kept", async () => {
  connect(nodeDriver());
  const later = STEPS.splice(1); // the site as it was first put online
  await migrate();
  await withTransaction((client) => seed(client, Date.now(), { password: "for-this-test-1" }));
  const all = async () => (await pool.query("SELECT * FROM queue_events ORDER BY id")).rows;
  const before = await all();
  assert.ok(before.length > 0);
  STEPS.push(...later);
  assert.deepEqual(await migrate(), later.map(([name]) => name));
  assert.deepEqual(await all(), before);
  const { rows } = await pool.query("INSERT INTO queue_events (entry_id, barber_id, actor, action) VALUES ($1, $2, 'owner', 'undone') RETURNING id", [before[0].entry_id, before[0].barber_id]);
  assert.ok(rows[0].id > before.at(-1).id);
  assert.deepEqual(await migrate(), []);
});
