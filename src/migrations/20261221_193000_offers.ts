import { sql, type MigrateUpArgs, type MigrateDownArgs } from '@payloadcms/db-postgres'
export async function up({ db }: MigrateUpArgs) {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS guardian_offer_drafts(
 product_id integer PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
 tenant_id integer NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 headline varchar(90) NOT NULL,copy varchar(160) NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
 CREATE INDEX IF NOT EXISTS guardian_offer_review ON guardian_offer_drafts(tenant_id,created_at DESC);`)
}
export async function down({ db }: MigrateDownArgs) {
  await db.execute(sql`SELECT 1`)
}
