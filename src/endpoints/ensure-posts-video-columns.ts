/**
 * DB setup: Posts Video & Enhanced RAG columns — GET/POST /api/provision-ops/ensure-posts-video-columns
 *
 * Adds first-class video duration & structured clip-index metadata to BOTH `posts`
 * and `_posts_v`, plus `chunk_kind` and `duration_seconds` to `post_transcript_chunks`
 * so LEO RAG can filter by video duration (clips vs shows vs 3h+ road trips) and
 * index framed clip summaries & Daily Précis briefings alongside raw transcripts.
 *
 * Payload Postgres naming convention:
 *   - live table (`posts`):     duration_seconds (numeric), video_meta (jsonb)
 *   - version table (`_posts_v`): version_duration_seconds (numeric), version_video_meta (jsonb)
 *
 * ⚠️ 2-DEPLOY RULE: Deploy and execute this endpoint on prod BEFORE registering
 * `durationSeconds` and `videoMeta` in `src/collections/Posts/index.ts`.
 *
 * Auth: super_admin OR ?key=<CRON_SECRET>. Idempotent.
 */
import type { PayloadHandler } from 'payload'

const STATEMENTS: string[] = [
  // Live table (`posts`)
  `ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "duration_seconds" numeric;`,
  `ALTER TABLE "posts" ADD COLUMN IF NOT EXISTS "video_meta" jsonb;`,
  `CREATE INDEX IF NOT EXISTS "posts_duration_seconds_idx" ON "posts" ("duration_seconds");`,

  // Versioned table (`_posts_v`) — version_ prefix twins
  `ALTER TABLE "_posts_v" ADD COLUMN IF NOT EXISTS "version_duration_seconds" numeric;`,
  `ALTER TABLE "_posts_v" ADD COLUMN IF NOT EXISTS "version_video_meta" jsonb;`,
  `CREATE INDEX IF NOT EXISTS "_posts_v_version_duration_seconds_idx" ON "_posts_v" ("version_duration_seconds");`,

  // Enhanced RAG table (`post_transcript_chunks`)
  `ALTER TABLE "post_transcript_chunks" ADD COLUMN IF NOT EXISTS "chunk_kind" varchar DEFAULT 'transcript';`,
  `ALTER TABLE "post_transcript_chunks" ADD COLUMN IF NOT EXISTS "duration_seconds" integer;`,
  `CREATE INDEX IF NOT EXISTS "post_transcript_chunks_chunk_kind_idx" ON "post_transcript_chunks" ("chunk_kind");`,
  `CREATE INDEX IF NOT EXISTS "post_transcript_chunks_duration_idx" ON "post_transcript_chunks" ("duration_seconds");`,
]

export const ensurePostsVideoColumnsHandler: PayloadHandler = async (req) => {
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

  const ran: number[] = []
  const errors: Array<{ i: number; error: string }> = []
  for (let i = 0; i < STATEMENTS.length; i++) {
    try {
      await pool.query(STATEMENTS[i])
      ran.push(i)
    } catch (e) {
      errors.push({ i, error: e instanceof Error ? e.message : String(e) })
    }
  }

  return Response.json({
    ok: errors.length === 0,
    ran: ran.length,
    total: STATEMENTS.length,
    errors,
  })
}
