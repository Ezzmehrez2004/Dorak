-- Free notifications ("your turn is close") sent through the browser.

-- One row per phone that allowed notifications.
CREATE TABLE push_subscriptions (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint    TEXT         NOT NULL UNIQUE,
  p256dh      VARCHAR(200) NOT NULL,
  auth        VARCHAR(100) NOT NULL,
  lang        CHAR(2)      NOT NULL DEFAULT 'ar' CHECK (lang IN ('ar', 'en')),
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions(user_id);

-- Which messages a ticket already got, so nobody is told twice.
ALTER TABLE queue_entries ADD COLUMN push_sent TEXT[] NOT NULL DEFAULT '{}';

-- Values the server creates for itself once, such as its notification keys.
CREATE TABLE app_settings (
  key         VARCHAR(40) PRIMARY KEY,
  value       JSONB       NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
