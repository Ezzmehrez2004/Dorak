-- Dorak migration 3: each shop owner gets their own password
-- (the shop name followed by 123) instead of the shared demo password.
--   01000000011  Salon El Ostaz      SalonElOstaz123
--   01000000012  Gentlemen's Corner  GentlemensCorner123
--   01000000013  Kasr El Shaar       KasrElShaar123
-- Stored as bcrypt hashes (cost 10), like every other password.
-- Customer demo accounts keep demo1234.

UPDATE users SET password_hash = '$2a$10$MzNWoePql9eCqptyvF4aIecLhnqtetX1bGb1ulets6skaL3rB3rO6'
  WHERE phone = '01000000011' AND role = 'owner';
UPDATE users SET password_hash = '$2a$10$rSqEHEc9FRn9Nbp0F6CjZuDgX0Fn7cWsuquLLBRYUqAmpyOM5JIHS'
  WHERE phone = '01000000012' AND role = 'owner';
UPDATE users SET password_hash = '$2a$10$tlc.ZYnvI.qyitzAJjRgfeUihruOqkJNexo/BL8foJEKcwAgoV0W2'
  WHERE phone = '01000000013' AND role = 'owner';
