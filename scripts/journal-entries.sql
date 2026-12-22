BEGIN;
SET LOCAL lock_timeout = '4s';
CREATE SCHEMA IF NOT EXISTS angel_journal;
REVOKE ALL ON SCHEMA angel_journal FROM PUBLIC;
CREATE TABLE IF NOT EXISTS angel_journal.entries (
 tenant_id integer NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
 owner_id integer NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
 day date NOT NULL,
 entry_key text NOT NULL,
 label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120),
 start_tenths integer,
 end_tenths integer,
 video_id text,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant_id,owner_id,day,entry_key),
 CHECK ((video_id IS NULL AND start_tenths IS NOT NULL AND start_tenths>=0 AND end_tenths IS NOT NULL AND end_tenths>start_tenths AND end_tenths-start_tenths<=30000)
 OR (video_id IS NOT NULL AND video_id ~ '^[A-Za-z0-9_-]{11}$' AND start_tenths IS NULL AND end_tenths IS NULL))
);
CREATE INDEX IF NOT EXISTS journal_day ON angel_journal.entries(tenant_id,owner_id,day);
REVOKE ALL ON TABLE angel_journal.entries FROM PUBLIC;
COMMIT;
