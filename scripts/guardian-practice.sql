CREATE TABLE IF NOT EXISTS guardian_practice_days (
 tenant_id integer NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 owner_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 revision uuid NOT NULL,
 snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object' AND octet_length(snapshot::text)<=32768),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,owner_id)
);
