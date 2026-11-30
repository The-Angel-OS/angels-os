/**
 * DB setup: Official @payloadcms/plugin-redirects tables (Multi-Tenant)
 *   GET/POST /api/provision-ops/ensure-redirects-tables
 *
 * 2-DEPLOY RULE (Oqtane #21.6 Option A):
 *   Deploy #1: Ship & execute this idempotent endpoint on prod Postgres BEFORE
 *              registering `redirectsPlugin` in `src/payload.config.ts`.
 *   Deploy #2: Register `@payloadcms/plugin-redirects` + `/dashboard/redirects` UI.
 *
 * Auth: super_admin OR ?key=<CRON_SECRET> OR Authorization: Bearer <CRON_SECRET>.
 * Idempotent.
 */
import type { PayloadHandler } from 'payload'

export const REDIRECTS_TABLE_STATEMENTS: string[] = [
  // ── Enums matching @payloadcms/plugin-redirects@3.93.0 ─────────────────
  `DO $$ BEGIN CREATE TYPE "enum_redirects_to_type" AS ENUM('reference', 'custom'); EXCEPTION WHEN duplicate_object THEN null; END $$;`,
  `DO $$ BEGIN CREATE TYPE "enum_redirects_type" AS ENUM('301', '302'); EXCEPTION WHEN duplicate_object THEN null; END $$;`,

  // ── Main table: redirects (with multi-tenant tenant_id) ────────────────
  `CREATE TABLE IF NOT EXISTS "redirects" (
     "id" serial PRIMARY KEY NOT NULL,
     "tenant_id" integer,
     "from" varchar NOT NULL,
     "to_type" "enum_redirects_to_type" DEFAULT 'reference',
     "to_url" varchar,
     "type" "enum_redirects_type" DEFAULT '301' NOT NULL,
     "updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
     "created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
   );`,
  `ALTER TABLE "redirects" ADD COLUMN IF NOT EXISTS "tenant_id" integer;`,
  `ALTER TABLE "redirects" ADD COLUMN IF NOT EXISTS "type" "enum_redirects_type" DEFAULT '301' NOT NULL;`,
  `CREATE INDEX IF NOT EXISTS "redirects_tenant_idx" ON "redirects" ("tenant_id");`,
  `CREATE INDEX IF NOT EXISTS "redirects_from_idx" ON "redirects" ("from");`,
  `CREATE INDEX IF NOT EXISTS "redirects_updated_at_idx" ON "redirects" ("updated_at");`,
  `CREATE INDEX IF NOT EXISTS "redirects_created_at_idx" ON "redirects" ("created_at");`,
  `DO $$ BEGIN
     ALTER TABLE "redirects" ADD CONSTRAINT "redirects_tenant_id_tenants_id_fk"
       FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL;
   EXCEPTION WHEN duplicate_object THEN null; END $$;`,

  // ── Polymorphic relations table: redirects_rels (pages + posts) ────────
  `CREATE TABLE IF NOT EXISTS "redirects_rels" (
     "id" serial PRIMARY KEY NOT NULL,
     "order" integer,
     "parent_id" integer NOT NULL,
     "path" varchar NOT NULL,
     "pages_id" integer,
     "posts_id" integer
   );`,
  `CREATE INDEX IF NOT EXISTS "redirects_rels_order_idx" ON "redirects_rels" ("order");`,
  `CREATE INDEX IF NOT EXISTS "redirects_rels_parent_idx" ON "redirects_rels" ("parent_id");`,
  `CREATE INDEX IF NOT EXISTS "redirects_rels_path_idx" ON "redirects_rels" ("path");`,
  `CREATE INDEX IF NOT EXISTS "redirects_rels_pages_id_idx" ON "redirects_rels" ("pages_id");`,
  `CREATE INDEX IF NOT EXISTS "redirects_rels_posts_id_idx" ON "redirects_rels" ("posts_id");`,
  `DO $$ BEGIN
     ALTER TABLE "redirects_rels" ADD CONSTRAINT "redirects_rels_parent_fk"
       FOREIGN KEY ("parent_id") REFERENCES "redirects"("id") ON DELETE CASCADE;
   EXCEPTION WHEN duplicate_object THEN null; END $$;`,
  `DO $$ BEGIN
     ALTER TABLE "redirects_rels" ADD CONSTRAINT "redirects_rels_pages_fk"
       FOREIGN KEY ("pages_id") REFERENCES "pages"("id") ON DELETE CASCADE;
   EXCEPTION WHEN duplicate_object THEN null; END $$;`,
  `DO $$ BEGIN
     ALTER TABLE "redirects_rels" ADD CONSTRAINT "redirects_rels_posts_fk"
       FOREIGN KEY ("posts_id") REFERENCES "posts"("id") ON DELETE CASCADE;
   EXCEPTION WHEN duplicate_object THEN null; END $$;`,

  // ── Locked-docs rel column so Payload Admin never throws on redirects ──
  `ALTER TABLE "payload_locked_documents_rels" ADD COLUMN IF NOT EXISTS "redirects_id" integer;`,
  `CREATE INDEX IF NOT EXISTS "payload_locked_documents_rels_redirects_id_idx" ON "payload_locked_documents_rels" ("redirects_id");`,
  `DO $$ BEGIN
     ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_redirects_fk"
       FOREIGN KEY ("redirects_id") REFERENCES "redirects"("id") ON DELETE CASCADE;
   EXCEPTION WHEN duplicate_object THEN null; END $$;`,
]

export const ensureRedirectsTablesHandler: PayloadHandler = async (req) => {
  const { payload, user } = req
  const url = new URL(req.url || '', 'http://localhost')
  const secret = process.env.CRON_SECRET
  const key = url.searchParams.get('key')
  const authHeader = req.headers?.get('authorization') || ''
  const isSuperAdmin = Boolean(
    user && ((user as { roles?: string[] }).roles || []).includes('super_admin'),
  )
  const keyOk = Boolean(secret && (key === secret || authHeader === `Bearer ${secret}`))
  if (!isSuperAdmin && !keyOk) {
    return Response.json({ error: 'super_admin or valid key required' }, { status: 403 })
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pool = (payload.db as any)?.pool
  if (!pool?.query) {
    return Response.json({ error: 'no pg pool on payload.db' }, { status: 500 })
  }

  const errors: Array<{ statement: string; error: string }> = []
  let applied = 0
  for (const sql of REDIRECTS_TABLE_STATEMENTS) {
    try {
      await pool.query(sql)
      applied++
    } catch (err) {
      errors.push({
        statement: sql.slice(0, 120),
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  let tablesExist = false
  try {
    const verify = await pool.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name IN ('redirects', 'redirects_rels')`,
    )
    tablesExist = (verify?.rows?.length ?? 0) === 2
  } catch {
    tablesExist = false
  }

  return Response.json({
    ok: errors.length === 0 && tablesExist,
    applied,
    tablesExist,
    errors,
  })
}
