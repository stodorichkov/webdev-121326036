-- 002: slice 2, signing up for events.
-- Counting the registrations of one event is the hot query of the feature.
CREATE INDEX IF NOT EXISTS registrations_event ON registrations (event_id);

-- AC-20: the database itself refuses a registration past the capacity, so two sign-ups for the
-- last place cannot both succeed, even from two processes. The service checks first to give a
-- readable message; this is the guarantee.
CREATE TRIGGER IF NOT EXISTS registrations_capacity
BEFORE INSERT ON registrations
WHEN (SELECT COUNT(*) FROM registrations WHERE event_id = NEW.event_id)
     >= (SELECT capacity FROM events WHERE id = NEW.event_id)
BEGIN
  SELECT RAISE(ABORT, 'event_full');
END;
