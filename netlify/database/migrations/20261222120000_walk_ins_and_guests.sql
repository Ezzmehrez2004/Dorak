-- Walk-ins added by the shop, joining without an account, and Arabic names.

-- People added at the shop have no phone number.
ALTER TABLE queue_entries ALTER COLUMN phone DROP NOT NULL;
-- Where the ticket came from: the website, the QR code on the shop's wall, or the barber.
ALTER TABLE queue_entries ADD COLUMN source VARCHAR(10) NOT NULL DEFAULT 'web'
  CHECK (source IN ('web', 'qr', 'barber'));

-- Guests give a name and number but have no password. They exist only for the
-- phone that created them (its session cookie), so typing someone else's
-- number never opens that person's account. Several guests may share a number;
-- real accounts still can't.
ALTER TABLE users ADD COLUMN verified BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD CONSTRAINT account_has_password CHECK (NOT verified OR password_hash IS NOT NULL);
ALTER TABLE users ADD CONSTRAINT owner_is_verified CHECK (role <> 'owner' OR verified);
ALTER TABLE users DROP CONSTRAINT users_phone_key;
CREATE UNIQUE INDEX one_account_per_phone ON users(phone) WHERE verified;
CREATE INDEX queue_entries_phone_idx ON queue_entries(phone, status);

-- Arabic versions of what customers read. Empty means: show the main one.
ALTER TABLE shops ADD COLUMN name_ar VARCHAR(80), ADD COLUMN area_ar VARCHAR(60),
  ADD COLUMN address_ar VARCHAR(160), ADD COLUMN hours_ar VARCHAR(60);
ALTER TABLE barbers ADD COLUMN name_ar VARCHAR(60), ADD COLUMN specialty_ar VARCHAR(60);
ALTER TABLE services ADD COLUMN name_ar VARCHAR(60);
