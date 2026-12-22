BEGIN;
SET LOCAL lock_timeout='4s';
CREATE TABLE IF NOT EXISTS angel_journal.pricing_policy (
 tenant_id integer PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
 target integer NOT NULL CHECK(target BETWEEN 0 AND 999999),
 fixed integer NOT NULL CHECK(fixed BETWEEN 0 AND 999999),
 rate integer NOT NULL CHECK(rate BETWEEN 0 AND 9999),
 reserve integer NOT NULL CHECK(reserve BETWEEN 0 AND 999999),
 revision integer NOT NULL DEFAULT 1,
 manager_id integer REFERENCES public.users(id) ON DELETE SET NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON angel_journal.pricing_policy FROM PUBLIC;
COMMIT;
