BEGIN;
SET LOCAL lock_timeout='4s';
CREATE TABLE IF NOT EXISTS angel_journal.quests(
 tenant_id integer NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 owner_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 space_id integer NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
 day date NOT NULL,
 kind text NOT NULL CHECK(kind IN ('photos','receipts','mileage','videos','journal')),
 state text NOT NULL CHECK(state IN ('done','dismissed')),
 decided_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,owner_id,space_id,day,kind)
);
REVOKE ALL ON TABLE angel_journal.quests FROM PUBLIC;
COMMIT;
