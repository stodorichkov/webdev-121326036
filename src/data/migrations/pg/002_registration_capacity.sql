-- 002: slice 2, signing up for events.
-- Counting the registrations of one event is the hot query of the feature.
CREATE INDEX registrations_event ON registrations (event_id);

-- AC-20: the database itself refuses a registration past the capacity. Locking the event row
-- makes two sign-ups for the same event wait for each other, so both cannot take the last place.
-- The service checks first to give a readable message; this is the guarantee.
CREATE FUNCTION registrations_capacity() RETURNS trigger AS $$
DECLARE
  cap INTEGER;
BEGIN
  SELECT capacity INTO cap FROM events WHERE id = NEW.event_id FOR UPDATE;
  IF (SELECT COUNT(*) FROM registrations WHERE event_id = NEW.event_id) >= cap THEN
    RAISE EXCEPTION 'event_full';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER registrations_capacity
BEFORE INSERT ON registrations
FOR EACH ROW EXECUTE FUNCTION registrations_capacity();
