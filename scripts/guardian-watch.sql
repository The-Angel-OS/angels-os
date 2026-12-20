-- One bounded assignment per private pilot desk. No tokens or chat text.
CREATE TABLE IF NOT EXISTS guardian_watch (
  space_id integer PRIMARY KEY,
  ticket text NOT NULL,
  operator_id integer NOT NULL,
  phase integer NOT NULL DEFAULT 0,
  state text NOT NULL,
  event_id integer,
  generation integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL
);
