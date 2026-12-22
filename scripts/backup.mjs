/*
 * Copies the whole Dorak database out, or back in.
 *
 *   node scripts/backup.mjs save    https://dorak.example.com             -> backups/dorak-<date>.json
 *   node scripts/backup.mjs restore https://dorak.example.com file.json --yes    REPLACES everything there
 *   node scripts/backup.mjs move    https://dorak.example.com --yes       the same, from the old
 *                                                          PostgreSQL database in DATABASE_URL
 *
 * The site must have ADMIN_TOKEN set, and the same value goes in ADMIN_TOKEN
 * here. Backups hold names, numbers and hashed passwords: keep them private.
 * "move" needs the pg package once: npm install --no-save pg
 */
import fs from "node:fs/promises";

const [command, site, ...rest] = process.argv.slice(2);
const token = process.env.ADMIN_TOKEN;
if (!["save", "restore", "move"].includes(command) || !/^https?:\/\//.test(site ?? "") || !token) {
  console.error("Usage: ADMIN_TOKEN=... node scripts/backup.mjs save|restore|move <site address> [file] [--yes]");
  process.exit(1);
}

async function api(path, body) {
  const res = await fetch(new URL(`/api/admin/${path}`, site), {
    method: body ? "POST" : "GET",
    headers: { "X-Admin-Token": token, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body && JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error?.message ?? `The site answered ${res.status}`);
  return data;
}

async function readSite() {
  const out = {};
  for (const table of (await api("export")).tables) {
    out[table] = [];
    let after = 0;
    do {
      const page = await api(`export?table=${table}&after=${after}`);
      out[table].push(...page.rows);
      after = page.after;
    } while (after !== null);
  }
  return out;
}

// The old database, in the new one's shapes. One moment in time, read only.
async function readPostgres() {
  const { default: pg } = await import("pg");
  pg.types.setTypeParser(20, Number);
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "false" ? undefined : { rejectUnauthorized: true } });
  await db.connect();
  const shape = (v) => (v instanceof Date ? v.getTime() : Buffer.isBuffer(v) ? { base64: v.toString("base64") } : v);
  const out = {};
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    for (const table of (await api("export")).tables) {
      const { rows } = await db.query(`SELECT * FROM ${table} ORDER BY 1`);
      out[table] = rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, shape(v)])));
    }
  } finally {
    await db.end();
  }
  return out;
}

async function write(data) {
  if (!rest.includes("--yes")) throw new Error(`This REPLACES everything on ${site}. Add --yes if you mean it.`);
  const { tables } = await api("import", { begin: true });
  for (const table of tables) {
    const rows = data[table] ?? [];
    const size = table === "barber_photos" ? 5 : 500;
    for (let i = 0; i < rows.length; i += size) await api("import", { table, rows: rows.slice(i, i + size) });
  }
  // Read it back and compare the counts.
  const now = await readSite();
  for (const table of tables) {
    if (now[table].length !== (data[table] ?? []).length) throw new Error(`${table}: sent ${data[table]?.length}, found ${now[table].length}`);
  }
}

const count = (data) => Object.entries(data).filter(([, r]) => r.length).map(([t, r]) => `${t} ${r.length}`).join(", ");
try {
  if (command === "save") {
    const data = await readSite();
    const file = `backups/dorak-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-")}.json`;
    await fs.mkdir("backups", { recursive: true });
    await fs.writeFile(file, JSON.stringify(data), { mode: 0o600 });
    console.log(`Saved ${file}: ${count(data)}`);
  } else {
    const data = command === "move" ? await readPostgres() : JSON.parse(await fs.readFile(rest.find((a) => !a.startsWith("--")), "utf8"));
    await write(data);
    console.log(`Done. Now on ${site}: ${count(data)}`);
  }
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
