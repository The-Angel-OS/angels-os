BEGIN;
SET LOCAL lock_timeout='4s';
ALTER TABLE public.space_memberships ADD COLUMN IF NOT EXISTS enrollment_source varchar;
CREATE TABLE IF NOT EXISTS angel_journal.category_scope(
 tenant_id integer NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 category_id integer PRIMARY KEY REFERENCES public.categories(id) ON DELETE CASCADE,
 scope text NOT NULL CHECK(scope IN ('posts','products','media','shared')),
 manager_id integer REFERENCES public.users(id) ON DELETE SET NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS angel_journal.media_labels(
 tenant_id integer NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 media_id integer PRIMARY KEY REFERENCES public.media(id) ON DELETE CASCADE,
 category_id integer NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
 manager_id integer REFERENCES public.users(id) ON DELETE SET NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS angel_journal.grant_reviews(
 tenant_id integer NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 membership_id integer NOT NULL REFERENCES public.space_memberships(id) ON DELETE CASCADE,
 revision timestamptz NOT NULL,
 decision text NOT NULL CHECK(decision IN ('confirmed','investigate')),
 manager_id integer REFERENCES public.users(id) ON DELETE SET NULL,
 reviewed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,membership_id,revision)
);
REVOKE ALL ON angel_journal.grant_reviews,angel_journal.category_scope,angel_journal.media_labels FROM PUBLIC;
COMMIT;
