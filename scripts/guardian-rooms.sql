CREATE TABLE IF NOT EXISTS guardian_rooms (
 id serial PRIMARY KEY,
 tenant_id integer NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
 capacity integer NOT NULL CHECK (capacity BETWEEN 1 AND 100000),
 created_by integer NOT NULL,
 UNIQUE (tenant_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS guardian_room_name ON guardian_rooms(tenant_id,lower(name));
CREATE TABLE IF NOT EXISTS guardian_reservations (
 id serial PRIMARY KEY,
 tenant_id integer NOT NULL,
 room_id integer NOT NULL,
 created_by integer NOT NULL,
 kind text NOT NULL CHECK (kind IN ('Service','Space','Event')),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 80),
 guests integer NOT NULL CHECK(guests > 0),
 starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL,
 occupied tstzrange NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 cancelled_at timestamptz,
 cancelled_by integer,
 FOREIGN KEY (tenant_id,room_id) REFERENCES guardian_rooms(tenant_id,id) ON DELETE CASCADE,
 CHECK (ends_at>starts_at AND occupied @> tstzrange(starts_at,ends_at,'[)') AND NOT lower_inf(occupied) AND NOT upper_inf(occupied)),
 EXCLUDE USING gist (int4range(room_id,room_id,'[]') WITH &&, occupied WITH &&) WHERE (cancelled_at IS NULL)
);
CREATE INDEX IF NOT EXISTS guardian_reservation_tenant ON guardian_reservations(tenant_id,starts_at) WHERE cancelled_at IS NULL;
