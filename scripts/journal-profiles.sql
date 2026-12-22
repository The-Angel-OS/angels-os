BEGIN;
SET LOCAL lock_timeout='4s';
CREATE TABLE IF NOT EXISTS angel_journal.vehicles(
 tenant_id integer NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 owner_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 slot text NOT NULL CHECK(slot IN ('van','escape','v1','v2','v3','v4')),
 name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 40),
 PRIMARY KEY(tenant_id,owner_id,slot)
);
CREATE UNIQUE INDEX IF NOT EXISTS journal_vehicle_names ON angel_journal.vehicles(tenant_id,owner_id,lower(name));
CREATE TABLE IF NOT EXISTS angel_journal.legacy_notes(
 tenant_id integer NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 owner_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 space_id integer NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
 media_id integer NOT NULL REFERENCES public.media(id) ON DELETE CASCADE,
 noted_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,owner_id,space_id,media_id)
);
REVOKE ALL ON TABLE angel_journal.vehicles,angel_journal.legacy_notes FROM PUBLIC;
COMMIT;
