CREATE TABLE IF NOT EXISTS guardian_security_routes (
  tenant_id integer PRIMARY KEY,
  domain text NOT NULL UNIQUE,
  space_id integer NOT NULL UNIQUE,
  channel_id integer NOT NULL UNIQUE,
  channel_slug text NOT NULL,
  last_sent timestamptz,
  lease_until timestamptz,
  claim text
);
