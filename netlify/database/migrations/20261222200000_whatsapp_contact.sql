-- The barber messages or calls customers himself.

-- What he already did for this ticket at its current place: 'near', 'turn' or 'call'.
ALTER TABLE queue_entries ADD COLUMN contacted TEXT[] NOT NULL DEFAULT '{}';
-- The language the customer joined in, so the message is in theirs.
ALTER TABLE queue_entries ADD COLUMN lang CHAR(2) NOT NULL DEFAULT 'ar' CHECK (lang IN ('ar', 'en'));

ALTER TABLE queue_events DROP CONSTRAINT queue_events_action_check;
ALTER TABLE queue_events ADD CONSTRAINT queue_events_action_check CHECK (action IN (
  'joined', 'confirm_requested', 'confirmed', 'moved_back', 'auto_no_show',
  'left', 'seated', 'served', 'no_show', 'postponed', 'messaged', 'called'));
