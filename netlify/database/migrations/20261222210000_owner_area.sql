-- Opening hours, breaks, the owner's PIN-locked area, and photos.

-- Minutes from midnight, Cairo time; closing may pass midnight (1500 = 1 am).
ALTER TABLE shops
  ADD COLUMN opens_min  INTEGER    NOT NULL DEFAULT 720,
  ADD COLUMN closes_min INTEGER    NOT NULL DEFAULT 1440,
  ADD COLUMN days_off   SMALLINT[] NOT NULL DEFAULT '{}', -- 0 = Sunday
  ADD CONSTRAINT hours_make_sense CHECK (opens_min BETWEEN 0 AND 1439 AND closes_min > opens_min AND closes_min <= opens_min + 1440);
UPDATE shops SET opens_min = 720, closes_min = 1440 WHERE name = 'Salon El Ostaz';
UPDATE shops SET opens_min = 780, closes_min = 1500 WHERE name = 'Gentlemen''s Corner';
UPDATE shops SET opens_min = 660, closes_min = 1380 WHERE name = 'Kasr El Shaar';

-- Barbers and services are switched off, not deleted, so past visits keep their names.
ALTER TABLE barbers
  ADD COLUMN active           BOOLEAN     NOT NULL DEFAULT TRUE,
  ADD COLUMN break_started_at TIMESTAMPTZ,
  ADD COLUMN break_until      TIMESTAMPTZ; -- empty: back when he's back
ALTER TABLE services ADD COLUMN active BOOLEAN NOT NULL DEFAULT TRUE;
-- Break time taken while this customer was in the chair.
ALTER TABLE queue_entries ADD COLUMN paused_ms INTEGER NOT NULL DEFAULT 0 CHECK (paused_ms >= 0);

ALTER TABLE users
  ADD COLUMN pin_hash         VARCHAR(100),
  ADD COLUMN pin_tries        SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN pin_locked_until TIMESTAMPTZ,
  ADD COLUMN session_version  INTEGER  NOT NULL DEFAULT 0; -- a new password logs out every other phone

-- Small files (the page shrinks them first), so no separate storage is needed yet.
CREATE TABLE barber_photos (
  id          SERIAL PRIMARY KEY,
  barber_id   INTEGER     NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
  mime        VARCHAR(20) NOT NULL CHECK (mime IN ('image/jpeg', 'image/webp')),
  data        BYTEA       NOT NULL CHECK (octet_length(data) <= 614400),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX barber_photos_barber_idx ON barber_photos(barber_id, id);
