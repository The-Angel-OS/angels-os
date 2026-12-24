-- Existing dates stay independent. A shared title is not proof of a series.
ALTER TABLE guardian_reservations ADD COLUMN IF NOT EXISTS series_id uuid;
CREATE INDEX IF NOT EXISTS guardian_series_dates ON guardian_reservations(tenant_id,series_id,starts_at)
 WHERE series_id IS NOT NULL AND cancelled_at IS NULL;
