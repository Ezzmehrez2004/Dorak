-- The sample passwords were printed in the README, and owners can now edit
-- their shop and post photos. These are private, random and stored hashed.
-- (npm run db:seed puts the known ones back, on a developer computer only.)
UPDATE users SET password_hash = '$2a$12$GeTgTzIa7/OI2GS0n5sb5OlEG9HEH6ZJTQH./Gif/rB8v7ov0hqRy', session_version = session_version + 1 WHERE phone = '01000000011' AND role = 'owner';
UPDATE users SET password_hash = '$2a$12$bog7uKsTxgR/GsIlrvdqh.ZqppzE7A9KNfMFNjDxlrTFrSS0Dl6k.', session_version = session_version + 1 WHERE phone = '01000000012' AND role = 'owner';
UPDATE users SET password_hash = '$2a$12$R56RNWKby3aik90bNS7DFOVgexoD7AjsiuAFBPxXKjsiy9PYFuOIW', session_version = session_version + 1 WHERE phone = '01000000013' AND role = 'owner';
UPDATE users SET password_hash = '$2a$12$cGd9oxFv8mbFi1B1WnH.OOm03hpSwopIpnQSazrvH9Lw/LJ6rbRRy', session_version = session_version + 1
  WHERE phone IN ('01000000001', '01000000002') AND role = 'customer';
