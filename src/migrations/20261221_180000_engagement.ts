import { sql, type MigrateUpArgs, type MigrateDownArgs } from '@payloadcms/db-postgres'
export async function up({ db }: MigrateUpArgs) {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS guardian_engagement(
 tenant integer NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 day date NOT NULL,kind text NOT NULL,source text NOT NULL,
 hits bigint NOT NULL DEFAULT 0,seconds bigint NOT NULL DEFAULT 0,depth bigint NOT NULL DEFAULT 0,exits bigint NOT NULL DEFAULT 0,
 PRIMARY KEY(tenant,day,kind,source));`)
}
// Preserve aggregate counters across application rollback.
export async function down({ db }: MigrateDownArgs) {
  await db.execute(sql`SELECT 1`)
}
