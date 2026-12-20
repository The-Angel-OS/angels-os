BEGIN;
CREATE SCHEMA IF NOT EXISTS angel_campaigns;
CREATE TABLE IF NOT EXISTS angel_campaigns.placements (
 tenant integer NOT NULL, placement text NOT NULL, revision integer NOT NULL DEFAULT 1,
 config jsonb NOT NULL, turn bigint NOT NULL DEFAULT 0, updated_by integer NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (tenant,placement)
);
CREATE TABLE IF NOT EXISTS angel_campaigns.receipts (
 token uuid PRIMARY KEY, tenant integer NOT NULL, placement text NOT NULL, creative text NOT NULL,
 title text NOT NULL, seen boolean NOT NULL DEFAULT false, clicked boolean NOT NULL DEFAULT false,
 expires timestamptz NOT NULL DEFAULT now()+interval '30 minutes'
);
CREATE INDEX IF NOT EXISTS campaign_expiry ON angel_campaigns.receipts (expires);
CREATE TABLE IF NOT EXISTS angel_campaigns.daily (
 tenant integer NOT NULL, placement text NOT NULL, creative text NOT NULL, day date NOT NULL,
 title text NOT NULL, views bigint NOT NULL DEFAULT 0, clicks bigint NOT NULL DEFAULT 0,
 PRIMARY KEY (tenant,placement,creative,day)
);

COMMIT;

