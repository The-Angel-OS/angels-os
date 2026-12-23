ALTER TABLE guardian_reservations ADD COLUMN IF NOT EXISTS source_id integer;
CREATE UNIQUE INDEX IF NOT EXISTS guardian_active_source
  ON guardian_reservations(tenant_id,kind,source_id) WHERE source_id IS NOT NULL AND cancelled_at IS NULL;

-- The source is locked on confirm. Later changes move the buffered interval
-- in the same transaction, so the existing exclusion constraint is decisive.
CREATE OR REPLACE FUNCTION guardian_move_room() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  category text := TG_ARGV[0];
  attendees numeric := 1;
  current_block guardian_reservations%ROWTYPE;
BEGIN
  SELECT * INTO current_block FROM guardian_reservations
    WHERE tenant_id=OLD.tenant_id AND kind=category AND source_id=OLD.id AND cancelled_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF TG_OP='DELETE' OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR
     NEW.status::text IN ('cancelled','no-show','pending','draft') THEN
    UPDATE guardian_reservations SET cancelled_at=now() WHERE id=current_block.id;
    RETURN NULL;
  END IF;
  IF NEW.status::text = 'completed' THEN RETURN NULL; END IF;
  IF category='Event' THEN attendees:=COALESCE(NEW.capacity_max_attendees,0); END IF;
  IF attendees<1 OR attendees>current_block.guests THEN
    RAISE EXCEPTION 'Release and recheck room capacity before changing attendance' USING ERRCODE='23514';
  END IF;
  IF NEW.start_date_time IS NULL OR NEW.end_date_time IS NULL OR NEW.end_date_time<=NEW.start_date_time THEN
    RAISE EXCEPTION 'Invalid room times' USING ERRCODE='23514';
  END IF;
  UPDATE guardian_reservations SET
    starts_at=NEW.start_date_time, ends_at=NEW.end_date_time,
    occupied=tstzrange(NEW.start_date_time-(starts_at-lower(occupied)),
                       NEW.end_date_time+(upper(occupied)-ends_at),'[)')
    WHERE id=current_block.id;
  RETURN NULL;
END $$;

CREATE OR REPLACE TRIGGER guardian_booking_room AFTER UPDATE OF tenant_id,status,start_date_time,end_date_time OR DELETE ON bookings
  FOR EACH ROW EXECUTE FUNCTION guardian_move_room('Service');
CREATE OR REPLACE TRIGGER guardian_event_room AFTER UPDATE OF tenant_id,status,start_date_time,end_date_time,capacity_max_attendees OR DELETE ON events
  FOR EACH ROW EXECUTE FUNCTION guardian_move_room('Event');
