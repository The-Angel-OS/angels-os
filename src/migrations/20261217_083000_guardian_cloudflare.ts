import { sql, type MigrateUpArgs, type MigrateDownArgs } from '@payloadcms/db-postgres'

export async function up({db}:MigrateUpArgs):Promise<void>{
  await db.execute(sql`
    ALTER TYPE enum_payload_jobs_task_slug ADD VALUE IF NOT EXISTS 'guardian-cloudflare';
    ALTER TYPE enum_payload_jobs_log_task_slug ADD VALUE IF NOT EXISTS 'guardian-cloudflare';
    CREATE TABLE IF NOT EXISTS guardian_cf_sync (
      singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
      completed_until timestamptz, last_success timestamptz,
      claim text, lease_until timestamptz
    );
    INSERT INTO guardian_cf_sync(singleton) VALUES (true) ON CONFLICT DO NOTHING;
  `)
}
export async function down(_args:MigrateDownArgs):Promise<void>{
  // Retain receipts and additive enum labels when reverting the app.
}
