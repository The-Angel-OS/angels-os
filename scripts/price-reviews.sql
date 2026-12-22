BEGIN;
SET LOCAL lock_timeout='4s';
CREATE TABLE IF NOT EXISTS angel_journal.price_reviews (
 tenant_id integer NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 product_id integer NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
 proposal text NOT NULL,
 cents integer NOT NULL CHECK(cents BETWEEN 100 AND 50000),
 reviewer integer REFERENCES public.users(id) ON DELETE SET NULL,
 reviewed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,product_id)
);
REVOKE ALL ON angel_journal.price_reviews FROM PUBLIC;
COMMIT;
