/**
 * DB setup: Reusable YouTube Post Blocks — GET/POST /api/provision-ops/ensure-youtube-post-blocks
 *
 * Provisions live + versioned Payload CMS block tables on `posts` (and `pages`) for:
 *   1. `episode_navigator` — generalized Next / Previous Video & Episode navigation block
 *      (replaces MLB-only hardcoding so Clearwater, MLB, Jon Levi, and all portals can use it)
 *   2. `youtube_controls` — manager-only 5-stage YouTube Studio Cockpit block
 *
 * 2-DEPLOY RULE: Deploy and execute this endpoint on prod BEFORE registering
 * `EpisodeNavigatorBlock` or `YouTubeControlsBlock` in `src/collections/Posts/index.ts`.
 *
 * Auth: super_admin OR ?key=<CRON_SECRET>. Idempotent.
 */
import type { PayloadHandler } from 'payload'

type BaseColl = 'posts' | 'pages'

function episodeNavigatorDDL(base: BaseColl): string[] {
  const v = `_${base}_v`
  const slug = 'episode_navigator'
  return [
    `CREATE TABLE IF NOT EXISTS "${base}_blocks_${slug}" (
       "_order" integer NOT NULL,
       "_parent_id" integer NOT NULL,
       "_path" text NOT NULL,
       "id" varchar PRIMARY KEY NOT NULL,
       "ordering_mode" varchar DEFAULT 'published_date',
       "scope_to_category" boolean DEFAULT true,
       "show_thumbnails" boolean DEFAULT true,
       "heading" varchar,
       "block_name" varchar
     );`,
    `CREATE INDEX IF NOT EXISTS "${base}_blocks_${slug}_order_idx" ON "${base}_blocks_${slug}" ("_order");`,
    `CREATE INDEX IF NOT EXISTS "${base}_blocks_${slug}_parent_id_idx" ON "${base}_blocks_${slug}" ("_parent_id");`,
    `CREATE INDEX IF NOT EXISTS "${base}_blocks_${slug}_path_idx" ON "${base}_blocks_${slug}" ("_path");`,
    `DO $$ BEGIN
       ALTER TABLE "${base}_blocks_${slug}" ADD CONSTRAINT "${base}_blocks_${slug}_parent_id_fk"
         FOREIGN KEY ("_parent_id") REFERENCES "${base}"("id") ON DELETE CASCADE;
     EXCEPTION WHEN duplicate_object THEN null; END $$;`,

    `CREATE SEQUENCE IF NOT EXISTS "${v}_blocks_${slug}_id_seq";`,
    `CREATE TABLE IF NOT EXISTS "${v}_blocks_${slug}" (
       "_order" integer NOT NULL,
       "_parent_id" integer NOT NULL,
       "_path" text NOT NULL,
       "id" integer PRIMARY KEY DEFAULT nextval('${v}_blocks_${slug}_id_seq') NOT NULL,
       "ordering_mode" varchar DEFAULT 'published_date',
       "scope_to_category" boolean DEFAULT true,
       "show_thumbnails" boolean DEFAULT true,
       "heading" varchar,
       "_uuid" varchar,
       "block_name" varchar
     );`,
    `ALTER SEQUENCE "${v}_blocks_${slug}_id_seq" OWNED BY "${v}_blocks_${slug}"."id";`,
    `CREATE INDEX IF NOT EXISTS "${v}_blocks_${slug}_order_idx" ON "${v}_blocks_${slug}" ("_order");`,
    `CREATE INDEX IF NOT EXISTS "${v}_blocks_${slug}_parent_id_idx" ON "${v}_blocks_${slug}" ("_parent_id");`,
    `CREATE INDEX IF NOT EXISTS "${v}_blocks_${slug}_path_idx" ON "${v}_blocks_${slug}" ("_path");`,
    `DO $$ BEGIN
       ALTER TABLE "${v}_blocks_${slug}" ADD CONSTRAINT "${v}_blocks_${slug}_parent_id_fk"
         FOREIGN KEY ("_parent_id") REFERENCES "${v}"("id") ON DELETE CASCADE;
     EXCEPTION WHEN duplicate_object THEN null; END $$;`,
  ]
}

function youtubeControlsDDL(base: BaseColl): string[] {
  const v = `_${base}_v`
  const slug = 'youtube_controls'
  return [
    `CREATE TABLE IF NOT EXISTS "${base}_blocks_${slug}" (
       "_order" integer NOT NULL,
       "_parent_id" integer NOT NULL,
       "_path" text NOT NULL,
       "id" varchar PRIMARY KEY NOT NULL,
       "video_url" varchar,
       "default_digest_preset" varchar DEFAULT 'trip_memoir',
       "default_collapsed" boolean DEFAULT true,
       "block_name" varchar
     );`,
    `CREATE INDEX IF NOT EXISTS "${base}_blocks_${slug}_order_idx" ON "${base}_blocks_${slug}" ("_order");`,
    `CREATE INDEX IF NOT EXISTS "${base}_blocks_${slug}_parent_id_idx" ON "${base}_blocks_${slug}" ("_parent_id");`,
    `CREATE INDEX IF NOT EXISTS "${base}_blocks_${slug}_path_idx" ON "${base}_blocks_${slug}" ("_path");`,
    `DO $$ BEGIN
       ALTER TABLE "${base}_blocks_${slug}" ADD CONSTRAINT "${base}_blocks_${slug}_parent_id_fk"
         FOREIGN KEY ("_parent_id") REFERENCES "${base}"("id") ON DELETE CASCADE;
     EXCEPTION WHEN duplicate_object THEN null; END $$;`,

    `CREATE SEQUENCE IF NOT EXISTS "${v}_blocks_${slug}_id_seq";`,
    `CREATE TABLE IF NOT EXISTS "${v}_blocks_${slug}" (
       "_order" integer NOT NULL,
       "_parent_id" integer NOT NULL,
       "_path" text NOT NULL,
       "id" integer PRIMARY KEY DEFAULT nextval('${v}_blocks_${slug}_id_seq') NOT NULL,
       "video_url" varchar,
       "default_digest_preset" varchar DEFAULT 'trip_memoir',
       "default_collapsed" boolean DEFAULT true,
       "_uuid" varchar,
       "block_name" varchar
     );`,
    `ALTER SEQUENCE "${v}_blocks_${slug}_id_seq" OWNED BY "${v}_blocks_${slug}"."id";`,
    `CREATE INDEX IF NOT EXISTS "${v}_blocks_${slug}_order_idx" ON "${v}_blocks_${slug}" ("_order");`,
    `CREATE INDEX IF NOT EXISTS "${v}_blocks_${slug}_parent_id_idx" ON "${v}_blocks_${slug}" ("_parent_id");`,
    `CREATE INDEX IF NOT EXISTS "${v}_blocks_${slug}_path_idx" ON "${v}_blocks_${slug}" ("_path");`,
    `DO $$ BEGIN
       ALTER TABLE "${v}_blocks_${slug}" ADD CONSTRAINT "${v}_blocks_${slug}_parent_id_fk"
         FOREIGN KEY ("_parent_id") REFERENCES "${v}"("id") ON DELETE CASCADE;
     EXCEPTION WHEN duplicate_object THEN null; END $$;`,
  ]
}

export const ensureYouTubePostBlocksHandler: PayloadHandler = async (req) => {
  const url = new URL(req.url || '', 'http://localhost')
  const key = url.searchParams.get('key') || req.headers?.get?.('x-cron-secret') || ''
  const cronSecret = process.env.CRON_SECRET || ''
  const isCron = Boolean(cronSecret) && key === cronSecret
  const roles = Array.isArray((req.user as { roles?: string[] } | undefined)?.roles)
    ? ((req.user as { roles?: string[] }).roles as string[])
    : []
  const isSuper = roles.includes('super_admin')

  if (!isCron && !isSuper) {
    return Response.json({ error: 'super_admin or CRON_SECRET required' }, { status: 401 })
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pool = (req.payload.db as any)?.pool
  if (!pool?.query) {
    return Response.json({ error: 'Postgres pool unavailable' }, { status: 500 })
  }

  const statements = [
    ...episodeNavigatorDDL('posts'),
    ...episodeNavigatorDDL('pages'),
    ...youtubeControlsDDL('posts'),
    ...youtubeControlsDDL('pages'),
  ]

  const errors: string[] = []
  let executed = 0
  for (const sql of statements) {
    try {
      await pool.query(sql)
      executed++
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e))
    }
  }

  const check = await pool.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public'
       AND (table_name LIKE '%blocks_episode_navigator%' OR table_name LIKE '%blocks_youtube_controls%')
     ORDER BY table_name`,
  )

  return Response.json({
    ok: errors.length === 0,
    executed,
    tables: check.rows.map((r: { table_name: string }) => r.table_name),
    errors,
  })
}
