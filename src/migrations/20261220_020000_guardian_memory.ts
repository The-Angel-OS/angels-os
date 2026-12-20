import { sql, type MigrateUpArgs, type MigrateDownArgs } from '@payloadcms/db-postgres'

export async function up({db}:MigrateUpArgs){
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS guardian_notes (
      id uuid PRIMARY KEY, owner_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category text NOT NULL CHECK(category IN ('Objective','Preference','Issue','Decision')),
      body text NOT NULL CHECK(length(body) BETWEEN 1 AND 360),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS guardian_notes_owner ON guardian_notes(owner_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS guardian_tool_counts (
      day date NOT NULL DEFAULT CURRENT_DATE, owner_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      outcome text NOT NULL, calls integer NOT NULL DEFAULT 1,
      PRIMARY KEY(day,owner_id,outcome)
    );
  `)
}
export async function down(_args:MigrateDownArgs) {} // Preserve operator records across rollback.
