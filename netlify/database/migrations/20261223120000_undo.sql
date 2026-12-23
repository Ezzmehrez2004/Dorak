-- The barber can take back his last tap. The log keeps both: what he did and that he undid it.
ALTER TABLE queue_events DROP CONSTRAINT queue_events_action_check;
ALTER TABLE queue_events ADD CONSTRAINT queue_events_action_check CHECK (action IN (
  'joined', 'confirm_requested', 'confirmed', 'moved_back', 'auto_no_show',
  'left', 'seated', 'served', 'no_show', 'postponed', 'messaged', 'called', 'undone'));
