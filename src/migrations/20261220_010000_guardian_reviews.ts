import { sql, type MigrateUpArgs, type MigrateDownArgs } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs) {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS guardian_patch_reviews (
      id uuid PRIMARY KEY,
      requester integer NOT NULL,
      tenant integer,
      revision text NOT NULL,
      module_path text NOT NULL,
      diff text NOT NULL,
      digest text NOT NULL,
      test_status text NOT NULL CHECK(test_status IN ('passed','failed','invalid','execution_failed')),
      created_at timestamptz NOT NULL DEFAULT now(),
      decision text CHECK(decision IN ('approved','rejected')),
      reviewer integer,
      decided_at timestamptz,
      CHECK(decision IS DISTINCT FROM 'approved' OR test_status='passed'),
      CHECK((decision IS NULL AND reviewer IS NULL AND decided_at IS NULL)
        OR (decision IS NOT NULL AND reviewer IS NOT NULL AND decided_at IS NOT NULL))
    );
    CREATE INDEX IF NOT EXISTS guardian_patch_time ON guardian_patch_reviews(created_at DESC);
  `)
}

// Preserve review evidence on application rollback.
export async function down(_args: MigrateDownArgs) {}
