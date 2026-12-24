CREATE TABLE IF NOT EXISTS guardian_portal_focus (
 tenant_id int NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 owner_id int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 body text NOT NULL CHECK(char_length(body) BETWEEN 1 AND 280),
 revision uuid NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(tenant_id,owner_id)
);
