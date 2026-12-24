CREATE TABLE IF NOT EXISTS guardian_credit_requests (
 id uuid PRIMARY KEY, tenant_id int NOT NULL REFERENCES tenants(id),
 owner_id int NOT NULL REFERENCES users(id), media_id int NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT now(), UNIQUE(tenant_id,owner_id,media_id)
);
CREATE TABLE IF NOT EXISTS guardian_credit_reviews (
 request_id uuid PRIMARY KEY REFERENCES guardian_credit_requests(id),
 reviewer_id int NOT NULL REFERENCES users(id),
 outcome text NOT NULL CHECK(outcome IN ('corroborated','insufficient')),
 reviewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guardian_credit_recent ON guardian_credit_requests(tenant_id,requested_at DESC);
