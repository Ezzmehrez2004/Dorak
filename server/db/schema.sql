-- Dorak database schema (PostgreSQL 14+).
-- Run with `npm run db:setup`. Drops and recreates every table, so it is
-- safe to run again on a development or demo database (never on real data).

DROP TABLE IF EXISTS queue_events, reviews, queue_entries, services, barbers,
  phone_verifications, users, shops CASCADE;

-- A barbershop. Owner accounts belong to exactly one shop.
CREATE TABLE shops (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(80)  NOT NULL,
  area        VARCHAR(60)  NOT NULL,
  address     VARCHAR(160) NOT NULL,
  hours       VARCHAR(60)  NOT NULL,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- Accounts. The mobile number is the login identity.
-- Customers have no shop; every owner has exactly one.
CREATE TABLE users (
  id             SERIAL PRIMARY KEY,
  role           VARCHAR(10)  NOT NULL CHECK (role IN ('customer', 'owner')),
  shop_id        INTEGER      REFERENCES shops(id) ON DELETE RESTRICT,
  name           VARCHAR(40)  NOT NULL CHECK (length(trim(name)) >= 2),
  phone          CHAR(11)     NOT NULL UNIQUE CHECK (phone ~ '^01[0125][0-9]{8}$'),
  password_hash  VARCHAR(100) NOT NULL,
  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT owner_has_shop CHECK ((role = 'owner') = (shop_id IS NOT NULL))
);

-- Sign-ups waiting for their SMS code. The account is only created in
-- `users` after the code is checked. The code itself is stored hashed.
CREATE TABLE phone_verifications (
  id             SERIAL PRIMARY KEY,
  name           VARCHAR(40)  NOT NULL,
  phone          CHAR(11)     NOT NULL UNIQUE CHECK (phone ~ '^01[0125][0-9]{8}$'),
  password_hash  VARCHAR(100) NOT NULL,
  code_hash      CHAR(64)     NOT NULL,
  attempts       SMALLINT     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  sent_at        TIMESTAMPTZ  NOT NULL,
  expires_at     TIMESTAMPTZ  NOT NULL,
  CHECK (expires_at > sent_at)
);

CREATE TABLE barbers (
  id         SERIAL PRIMARY KEY,
  shop_id    INTEGER     NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  name       VARCHAR(60) NOT NULL,
  specialty  VARCHAR(60) NOT NULL,
  years      SMALLINT    NOT NULL CHECK (years BETWEEN 0 AND 70)
);
CREATE INDEX barbers_shop_idx ON barbers(shop_id);

CREATE TABLE services (
  id         SERIAL PRIMARY KEY,
  barber_id  INTEGER     NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
  name       VARCHAR(60) NOT NULL,
  duration   SMALLINT    NOT NULL CHECK (duration BETWEEN 5 AND 240), -- minutes
  price      INTEGER     NOT NULL CHECK (price >= 0),                 -- EGP
  UNIQUE (barber_id, name)
);

-- One ticket in a barber's queue, from joining to served / no-show / cancelled.
-- user_id is null only for sample walk-in customers who have no account.
CREATE TABLE queue_entries (
  id                    SERIAL PRIMARY KEY,
  barber_id             INTEGER     NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
  service_id            INTEGER     NOT NULL REFERENCES services(id),
  user_id               INTEGER     REFERENCES users(id) ON DELETE SET NULL,
  customer_name         VARCHAR(40) NOT NULL,
  phone                 CHAR(11)    NOT NULL,
  type                  VARCHAR(10) NOT NULL CHECK (type IN ('walk_in', 'priority')),
  status                VARCHAR(10) NOT NULL DEFAULT 'waiting'
                          CHECK (status IN ('waiting', 'in_chair', 'served', 'no_show', 'cancelled')),
  priority_fee          INTEGER     NOT NULL DEFAULT 0 CHECK (priority_fee >= 0),
  joined_at             TIMESTAMPTZ NOT NULL DEFAULT now(), -- reset when moved to the back
  started_at            TIMESTAMPTZ,
  finished_at           TIMESTAMPTZ,
  confirm_requested_at  TIMESTAMPTZ,
  confirmed_at          TIMESTAMPTZ,
  moved_back            SMALLINT    NOT NULL DEFAULT 0 CHECK (moved_back >= 0),
  CHECK (type = 'priority' OR priority_fee = 0),
  CHECK (status <> 'in_chair' OR started_at IS NOT NULL),
  CHECK (status NOT IN ('served', 'no_show', 'cancelled') OR finished_at IS NOT NULL)
);
CREATE INDEX queue_entries_barber_status_idx ON queue_entries(barber_id, status);
CREATE INDEX queue_entries_user_idx ON queue_entries(user_id, joined_at DESC);

-- Integrity rules the database enforces even if two requests race:
-- a customer holds at most one active ticket anywhere...
CREATE UNIQUE INDEX one_active_ticket_per_user
  ON queue_entries(user_id) WHERE status IN ('waiting', 'in_chair') AND user_id IS NOT NULL;
-- ...and a barber has at most one customer in the chair.
CREATE UNIQUE INDEX one_in_chair_per_barber
  ON queue_entries(barber_id) WHERE status = 'in_chair';

-- Verified reviews: one per served visit.
CREATE TABLE reviews (
  id              SERIAL PRIMARY KEY,
  queue_entry_id  INTEGER      NOT NULL UNIQUE REFERENCES queue_entries(id) ON DELETE CASCADE,
  barber_id       INTEGER      NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
  customer_name   VARCHAR(40)  NOT NULL,
  rating          SMALLINT     NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment         VARCHAR(300) NOT NULL DEFAULT '',
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX reviews_barber_idx ON reviews(barber_id, created_at DESC);

-- Audit trail for the fair-queue workflow (Phase 4). Every change to a
-- ticket is recorded here: who did it (customer, owner or the automatic
-- rules) and why. Rows are only ever inserted, never updated.
CREATE TABLE queue_events (
  id             BIGSERIAL PRIMARY KEY,
  entry_id       INTEGER     NOT NULL REFERENCES queue_entries(id) ON DELETE CASCADE,
  barber_id      INTEGER     NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
  actor          VARCHAR(10) NOT NULL CHECK (actor IN ('customer', 'owner', 'system')),
  actor_user_id  INTEGER     REFERENCES users(id) ON DELETE SET NULL,
  action         VARCHAR(20) NOT NULL CHECK (action IN (
                   'joined', 'confirm_requested', 'confirmed', 'moved_back', 'auto_no_show',
                   'left', 'seated', 'served', 'no_show')),
  details        JSONB       NOT NULL DEFAULT '{}',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX queue_events_entry_idx ON queue_events(entry_id, id);
CREATE INDEX queue_events_barber_idx ON queue_events(barber_id, id DESC);
