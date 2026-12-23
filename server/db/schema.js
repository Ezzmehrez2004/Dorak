/*
 * The tables, as steps applied in order. Each step runs once per database and
 * is remembered in schema_migrations. Never change a step that has been live:
 * add a new one at the end.
 */
import { SQL_NOW, pool, withTransaction } from "../src/db.js";

const NOW = `(${SQL_NOW})`;
const PHONE = "GLOB '01[0125][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'";

export const STEPS = [
  [
    "0001_tables",
    `
-- A barbershop. Minutes are counted from midnight, Cairo time; closing may
-- pass midnight (1500 = 1 am). days_off: 0 = Sunday. *_ar: the Arabic version.
CREATE TABLE shops (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  name_ar     TEXT,
  area        TEXT NOT NULL,
  area_ar     TEXT,
  address     TEXT NOT NULL,
  address_ar  TEXT,
  opens_min   INTEGER NOT NULL DEFAULT 720,
  closes_min  INTEGER NOT NULL DEFAULT 1440,
  days_off    TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(days_off)),
  created_at  INTEGER NOT NULL DEFAULT ${NOW},
  CHECK (opens_min BETWEEN 0 AND 1439 AND closes_min > opens_min AND closes_min <= opens_min + 1440)
);

-- Accounts. The mobile number is the login. Guests (verified = 0) have no
-- password and exist only for the phone that created them; several may share
-- a number, real accounts can't.
CREATE TABLE users (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  role              TEXT NOT NULL CHECK (role IN ('customer', 'owner')),
  shop_id           INTEGER REFERENCES shops(id) ON DELETE RESTRICT,
  name              TEXT NOT NULL CHECK (length(trim(name)) >= 2),
  phone             TEXT NOT NULL CHECK (phone ${PHONE}),
  password_hash     TEXT,
  verified          INTEGER NOT NULL DEFAULT 1 CHECK (verified IN (0, 1)),
  pin_hash          TEXT,
  pin_tries         INTEGER NOT NULL DEFAULT 0,
  pin_locked_until  INTEGER,
  session_version   INTEGER NOT NULL DEFAULT 0, -- a new password logs out every other phone
  created_at        INTEGER NOT NULL DEFAULT ${NOW},
  CHECK ((role = 'owner') = (shop_id IS NOT NULL)),
  CHECK (verified = 0 OR password_hash IS NOT NULL),
  CHECK (role <> 'owner' OR verified = 1)
);
CREATE UNIQUE INDEX one_account_per_phone ON users(phone) WHERE verified = 1;

-- Sign-ups waiting for their code, which is stored hashed.
CREATE TABLE phone_verifications (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  name           TEXT NOT NULL,
  phone          TEXT NOT NULL UNIQUE CHECK (phone ${PHONE}),
  password_hash  TEXT NOT NULL,
  code_hash      TEXT NOT NULL,
  attempts       INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  sent_at        INTEGER NOT NULL,
  expires_at     INTEGER NOT NULL,
  CHECK (expires_at > sent_at)
);

-- Barbers and services are switched off, not deleted, so past visits keep their names.
CREATE TABLE barbers (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  shop_id           INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  name_ar           TEXT,
  specialty         TEXT NOT NULL,
  specialty_ar      TEXT,
  years             INTEGER NOT NULL CHECK (years BETWEEN 0 AND 70),
  active            INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  break_started_at  INTEGER,
  break_until       INTEGER -- empty: back when he's back
);
CREATE INDEX barbers_shop_idx ON barbers(shop_id);

CREATE TABLE services (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  barber_id  INTEGER NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  name_ar    TEXT,
  duration   INTEGER NOT NULL CHECK (duration BETWEEN 5 AND 240), -- minutes
  price      INTEGER NOT NULL CHECK (price >= 0),                 -- EGP
  active     INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  UNIQUE (barber_id, name)
);

-- One turn in a barber's line, from joining to served, no-show or cancelled.
CREATE TABLE queue_entries (
  id                    INTEGER PRIMARY KEY AUTOINCREMENT,
  barber_id             INTEGER NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
  service_id            INTEGER NOT NULL REFERENCES services(id),
  user_id               INTEGER REFERENCES users(id) ON DELETE SET NULL, -- empty: added by the barber
  customer_name         TEXT NOT NULL,
  phone                 TEXT,
  type                  TEXT NOT NULL CHECK (type IN ('walk_in', 'priority')),
  status                TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'in_chair', 'served', 'no_show', 'cancelled')),
  source                TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'qr', 'barber')),
  lang                  TEXT NOT NULL DEFAULT 'ar' CHECK (lang IN ('ar', 'en')),
  priority_fee          INTEGER NOT NULL DEFAULT 0 CHECK (priority_fee >= 0),
  joined_at             INTEGER NOT NULL DEFAULT ${NOW}, -- changes when moved in the line
  started_at            INTEGER,
  finished_at           INTEGER,
  confirm_requested_at  INTEGER,
  confirmed_at          INTEGER,
  moved_back            INTEGER NOT NULL DEFAULT 0 CHECK (moved_back >= 0),
  paused_ms             INTEGER NOT NULL DEFAULT 0 CHECK (paused_ms >= 0), -- breaks taken during the haircut
  contacted             TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(contacted)), -- 'near', 'turn', 'later', 'call'
  push_sent             TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(push_sent)),
  CHECK (type = 'priority' OR priority_fee = 0),
  CHECK (status <> 'in_chair' OR started_at IS NOT NULL),
  CHECK (status NOT IN ('served', 'no_show', 'cancelled') OR finished_at IS NOT NULL)
);
CREATE INDEX queue_entries_barber_idx ON queue_entries(barber_id, status);
CREATE INDEX queue_entries_user_idx ON queue_entries(user_id, joined_at DESC);
-- For "served today" and the owner's numbers, without reading old visits.
CREATE INDEX queue_entries_served_idx ON queue_entries(barber_id, finished_at) WHERE status = 'served';
CREATE INDEX queue_entries_joined_idx ON queue_entries(barber_id, joined_at);
CREATE INDEX queue_entries_phone_idx ON queue_entries(phone, status);
-- Everyone in a line right now: a short list, however many past visits there are.
CREATE INDEX queue_entries_live_idx ON queue_entries(barber_id) WHERE status IN ('waiting', 'in_chair');
CREATE UNIQUE INDEX one_active_ticket_per_user ON queue_entries(user_id) WHERE status IN ('waiting', 'in_chair') AND user_id IS NOT NULL;
CREATE UNIQUE INDEX one_in_chair_per_barber ON queue_entries(barber_id) WHERE status = 'in_chair';

-- Verified reviews: one per served visit.
CREATE TABLE reviews (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  queue_entry_id  INTEGER NOT NULL UNIQUE REFERENCES queue_entries(id) ON DELETE CASCADE,
  barber_id       INTEGER NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
  customer_name   TEXT NOT NULL,
  rating          INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment         TEXT NOT NULL DEFAULT '',
  created_at      INTEGER NOT NULL DEFAULT ${NOW}
);
CREATE INDEX reviews_barber_idx ON reviews(barber_id, created_at DESC);

-- What happened to each turn, who did it and why. Only ever added to.
CREATE TABLE queue_events (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id       INTEGER NOT NULL REFERENCES queue_entries(id) ON DELETE CASCADE,
  barber_id      INTEGER NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
  actor          TEXT NOT NULL CHECK (actor IN ('customer', 'owner', 'system')),
  actor_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action         TEXT NOT NULL CHECK (action IN (
                   'joined', 'confirm_requested', 'confirmed', 'moved_back', 'auto_no_show',
                   'left', 'seated', 'served', 'no_show', 'postponed', 'messaged', 'called')),
  details        TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(details)),
  created_at     INTEGER NOT NULL DEFAULT ${NOW}
);
CREATE INDEX queue_events_entry_idx ON queue_events(entry_id, id);
CREATE INDEX queue_events_barber_idx ON queue_events(barber_id, id DESC);

-- Small files: the page shrinks them first.
CREATE TABLE barber_photos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  barber_id   INTEGER NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
  mime        TEXT NOT NULL CHECK (mime IN ('image/jpeg', 'image/webp')),
  data        BLOB NOT NULL CHECK (length(data) <= 614400),
  created_at  INTEGER NOT NULL DEFAULT ${NOW}
);
CREATE INDEX barber_photos_barber_idx ON barber_photos(barber_id, id);

-- Phones that allowed notifications (switched off for now, see FEATURES).
CREATE TABLE push_subscriptions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint    TEXT NOT NULL UNIQUE,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  lang        TEXT NOT NULL DEFAULT 'ar' CHECK (lang IN ('ar', 'en')),
  created_at  INTEGER NOT NULL DEFAULT ${NOW}
);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions(user_id);

-- Values the server makes for itself once, such as its notification keys.
CREATE TABLE app_settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL CHECK (json_valid(value)),
  created_at  INTEGER NOT NULL DEFAULT ${NOW}
);

-- Tries at passwords and codes, counted here so a restart doesn't forget them.
CREATE TABLE rate_limits (
  key        TEXT PRIMARY KEY,
  hits       INTEGER NOT NULL,
  resets_at  INTEGER NOT NULL
);
`,
  ],
  [
    "0002_undo",
    `
-- The barber can take back his last tap: "undone" joins the list of actions.
-- SQLite can't change a CHECK, so the table is made again and the rows copied.
CREATE TABLE queue_events_new (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id       INTEGER NOT NULL REFERENCES queue_entries(id) ON DELETE CASCADE,
  barber_id      INTEGER NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
  actor          TEXT NOT NULL CHECK (actor IN ('customer', 'owner', 'system')),
  actor_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action         TEXT NOT NULL CHECK (action IN (
                   'joined', 'confirm_requested', 'confirmed', 'moved_back', 'auto_no_show',
                   'left', 'seated', 'served', 'no_show', 'postponed', 'messaged', 'called', 'undone')),
  details        TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(details)),
  created_at     INTEGER NOT NULL DEFAULT ${NOW}
);
INSERT INTO queue_events_new (id, entry_id, barber_id, actor, actor_user_id, action, details, created_at)
  SELECT id, entry_id, barber_id, actor, actor_user_id, action, details, created_at FROM queue_events ORDER BY id;
DROP TABLE queue_events;
ALTER TABLE queue_events_new RENAME TO queue_events;
CREATE INDEX queue_events_entry_idx ON queue_events(entry_id, id);
CREATE INDEX queue_events_barber_idx ON queue_events(barber_id, id DESC);
`,
  ],
];

// In an order where every row's parents come first: for backups and wiping.
export const TABLES = ["shops", "users", "phone_verifications", "barbers", "services", "queue_entries", "reviews", "queue_events", "barber_photos", "push_subscriptions", "app_settings"];

// Applies the steps this database hasn't had yet. Safe on every start.
export async function migrate() {
  await pool.script(`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL DEFAULT ${NOW})`);
  const { rows } = await pool.query("SELECT name FROM schema_migrations");
  const had = new Set(rows.map((r) => r.name));
  const applied = [];
  for (const [name, sql] of STEPS) {
    if (had.has(name)) continue;
    await withTransaction(async (client) => {
      await client.script(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
    });
    applied.push(name);
  }
  return applied;
}

// Empties every table and starts the numbers from 1 again.
export async function wipe(client) {
  for (const table of [...TABLES].reverse()) await client.query(`DELETE FROM ${table}`);
  await client.query("DELETE FROM sqlite_sequence");
}
