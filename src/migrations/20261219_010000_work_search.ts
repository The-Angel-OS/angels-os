import { sql, type MigrateUpArgs, type MigrateDownArgs } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
    DO $$ BEGIN
      CREATE TYPE enum_works_search_visibility AS ENUM ('full', 'landing', 'off');
    EXCEPTION WHEN duplicate_object THEN NULL;
    END $$;
    ALTER TABLE works
      ADD COLUMN IF NOT EXISTS search_visibility enum_works_search_visibility NOT NULL DEFAULT 'full',
      ADD COLUMN IF NOT EXISTS feature_on_flagship boolean DEFAULT false;
  `)
}

// Retain publisher choices when rolling back application code.
export async function down(_args: MigrateDownArgs): Promise<void> {}
