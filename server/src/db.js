/*
 * The database: SQLite, in one of two places. On the live site it lives inside
 * a Cloudflare Durable Object (see worker/index.js); on a developer's computer
 * and in the tests it is Node's own SQLite (see db/node-driver.js). Whoever
 * starts the app calls connect() with one of them.
 *
 * Every query goes through pool.query(text, values) with $1, $2... in the
 * text: values are never pasted into SQL. Dates are stored as milliseconds,
 * lists and objects as JSON, yes/no as 1/0; this file converts both ways.
 *
 * Only one thing happens at a time. A transaction runs alone from start to
 * end, and everything else waits, so two people can't both read the same line
 * and act on it.
 */
let driver = null;
let running = null; // the open transaction, if any
let version = 0; // goes up with every change

export function connect(next) {
  driver = next;
  running = null;
  answers.clear();
}

// The time now, inside SQL.
export const SQL_NOW = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";

const BOOLEANS = new Set(["verified", "active", "has_review", "auto", "current"]);
const JSONS = new Set(["days_off", "daysOff", "shop_days_off", "contacted", "push_sent", "details", "value", "photos"]);

function toSql(v) {
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return v.getTime();
  if (typeof v === "boolean") return v ? 1 : 0;
  if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return v;
  if (typeof v === "object") return JSON.stringify(v);
  return v;
}

function fromSql(row) {
  const out = {};
  for (const [key, v] of Object.entries(row)) {
    if (v === null) out[key] = null;
    else if (BOOLEANS.has(key)) out[key] = v === 1;
    else if (JSONS.has(key)) out[key] = JSON.parse(v);
    else if (v instanceof ArrayBuffer) out[key] = Buffer.from(v);
    else if (ArrayBuffer.isView(v)) out[key] = Buffer.from(v.buffer, v.byteOffset, v.byteLength);
    else out[key] = v;
  }
  return out;
}

// What each "must be unique" rule in db/schema.js is called.
const UNIQUE = {
  "queue_entries.user_id": "one_active_ticket_per_user",
  "queue_entries.barber_id": "one_in_chair_per_barber",
  "reviews.queue_entry_id": "one_review_per_visit",
  "users.phone": "one_account_per_phone",
};

function run(text, values = []) {
  try {
    const rows = driver.all(text.replace(/\$(\d+)/g, "?$1"), values.map(toSql)).map(fromSql);
    const write = /^\s*(INSERT|UPDATE|DELETE)\b/i.test(text);
    if (write && !text.includes("rate_limits")) version++;
    const silentWrite = write && !/\bRETURNING\b/i.test(text);
    return { rows, rowCount: silentWrite ? driver.all("SELECT changes() AS n", [])[0].n : rows.length };
  } catch (err) {
    const column = /UNIQUE constraint failed: (\w+\.\w+)/.exec(err.message)?.[1];
    if (column) err.unique = UNIQUE[column] ?? column;
    throw err;
  }
}

/*
 * Keeps an answer until something in the database changes, or `seconds` pass
 * (waits count down on their own). Every reader of a busy page shares it, so
 * a hundred people watching cost about as much as one.
 */
const answers = new Map();
export async function shared(key, seconds, make) {
  const kept = answers.get(key);
  if (kept && kept.version === version && Date.now() < kept.until) return kept.value;
  const until = Date.now() + seconds * 1000;
  let before;
  let value;
  // Making it may itself change something (the fair-queue rules): then make it again.
  for (let i = 0; i < 3; i++) {
    before = version;
    value = await make();
    if (before === version) break;
  }
  if (before === version) {
    if (answers.size > 500) answers.clear();
    answers.set(key, { version, until, value });
  }
  return value;
}

export const pool = {
  async query(text, values) {
    while (running) await running;
    return run(text, values);
  },
  // Several statements at once, for creating tables.
  async script(text) {
    while (running) await running;
    driver.script(text);
  },
};

/*
 * Run `work(client)` as one step: all of it happens, or none of it. Inside,
 * use `client`; pool.query would wait for this very transaction to end.
 */
const client = { query: async (text, values) => run(text, values), script: async (text) => driver.script(text) };
export async function withTransaction(work) {
  while (running) await running;
  let done;
  running = new Promise((resolve) => (done = resolve));
  try {
    return await driver.transaction(() => work(client));
  } finally {
    running = null;
    done();
  }
}
