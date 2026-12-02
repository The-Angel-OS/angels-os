/**
 * The Chronicler — Postgres store (raw SQL via payload.db.pool).
 *
 * Tables are NOT registered in Payload config, so creating them is a safe single
 * deploy (same pattern as post_transcript_chunks): `ensureChronicleTables` is
 * idempotent and runs lazily before every operation.
 */
import type { Payload } from 'payload'
import { getSetting, setSetting } from '@/services/SettingService'
import type { ChronicleTemplate, ExtractedFact, LedgerFactRow } from './chronicler'
import { factHash, normalizeChronicleTemplate, normalizeTime, slugify } from './chronicler'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Pool = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number }> }

export function getPool(payload: Payload): Pool {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pool = (payload?.db as any)?.pool
  if (!pool?.query) throw new Error('Postgres pool unavailable')
  return pool
}

let ensured = false
export async function ensureChronicleTables(pool: Pool): Promise<void> {
  if (ensured) return
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "chronicle_runs" (
      "id" serial PRIMARY KEY,
      "tenant_id" integer NOT NULL,
      "post_id" integer NOT NULL,
      "granularity" text NOT NULL,
      "lens" text NOT NULL DEFAULT 'memoir',
      "status" text NOT NULL,
      "facts_count" integer NOT NULL DEFAULT 0,
      "model" text,
      "input_tokens" integer NOT NULL DEFAULT 0,
      "output_tokens" integer NOT NULL DEFAULT 0,
      "error" text,
      "created_at" timestamptz NOT NULL DEFAULT now(),
      "updated_at" timestamptz NOT NULL DEFAULT now(),
      UNIQUE ("post_id", "granularity")
    );
    CREATE INDEX IF NOT EXISTS "chronicle_runs_tenant_idx" ON "chronicle_runs" ("tenant_id", "granularity", "status");
    CREATE TABLE IF NOT EXISTS "chronicle_facts" (
      "id" serial PRIMARY KEY,
      "tenant_id" integer NOT NULL,
      "post_id" integer NOT NULL,
      "post_slug" text,
      "post_title" text,
      "granularity" text NOT NULL,
      "time_key" text NOT NULL,
      "time_sort" text NOT NULL,
      "time_precision" text NOT NULL,
      "time_basis" text NOT NULL,
      "place_name" text,
      "place_slug" text,
      "lat" double precision,
      "lng" double precision,
      "entities" jsonb NOT NULL DEFAULT '[]'::jsonb,
      "kind" text NOT NULL,
      "fact" text NOT NULL,
      "quote" text,
      "start_sec" integer,
      "source_url" text,
      "fact_hash" text NOT NULL,
      "created_at" timestamptz NOT NULL DEFAULT now(),
      UNIQUE ("tenant_id", "post_id", "granularity", "fact_hash")
    );
    CREATE INDEX IF NOT EXISTS "chronicle_facts_timeline_idx" ON "chronicle_facts" ("tenant_id", "time_sort");
    CREATE INDEX IF NOT EXISTS "chronicle_facts_place_idx" ON "chronicle_facts" ("tenant_id", "place_slug");
    CREATE TABLE IF NOT EXISTS "chronicle_documents" (
      "id" serial PRIMARY KEY,
      "tenant_id" integer NOT NULL,
      "scope_key" text NOT NULL,
      "style" text NOT NULL,
      "title" text,
      "markdown" text NOT NULL,
      "fact_count" integer NOT NULL DEFAULT 0,
      "cited_fact_ids" jsonb NOT NULL DEFAULT '[]'::jsonb,
      "model" text,
      "input_tokens" integer NOT NULL DEFAULT 0,
      "output_tokens" integer NOT NULL DEFAULT 0,
      "created_at" timestamptz NOT NULL DEFAULT now(),
      "updated_at" timestamptz NOT NULL DEFAULT now(),
      UNIQUE ("tenant_id", "scope_key", "style")
    );
  `)
  ensured = true
}

export interface PendingPost {
  postId: number
  slug: string | null
  title: string | null
  chunks: number
  chars: number
}

export async function selectPendingPosts(
  pool: Pool,
  tenantId: number,
  granularity: string,
  limit: number,
  retryErrors: boolean,
  postIds?: number[],
): Promise<PendingPost[]> {
  const params: unknown[] = [tenantId, granularity, retryErrors, limit]
  let idFilter = ''
  if (postIds?.length) {
    params.push(postIds)
    idFilter = `AND c."post_id" = ANY($5::int[])`
  }
  const res = await pool.query(
    `SELECT c."post_id", max(c."post_slug") AS slug, max(c."post_title") AS title,
            count(*)::int AS chunks, coalesce(sum(length(c."content")), 0)::int AS chars
       FROM "post_transcript_chunks" c
       LEFT JOIN "chronicle_runs" r ON r."post_id" = c."post_id" AND r."granularity" = $2
      WHERE c."tenant_id" = $1 AND (r."id" IS NULL OR ($3 AND r."status" = 'error')) ${idFilter}
      GROUP BY c."post_id"
      ORDER BY c."post_id" ASC
      LIMIT $4`,
    params,
  )
  return res.rows.map((r) => ({ postId: Number(r.post_id), slug: r.slug, title: r.title, chunks: r.chunks, chars: r.chars }))
}

export async function loadChunks(
  pool: Pool,
  postId: number,
): Promise<Array<{ startSec: number | null; videoUrl: string | null; content: string }>> {
  const res = await pool.query(
    `SELECT "start_sec", "video_url", "content" FROM "post_transcript_chunks"
      WHERE "post_id" = $1 ORDER BY "block_id" NULLS FIRST, "chunk_index" ASC`,
    [postId],
  )
  return res.rows.map((r) => ({
    startSec: r.start_sec === null ? null : Number(r.start_sec),
    videoUrl: r.video_url,
    content: String(r.content || ''),
  }))
}

export async function saveRunWithFacts(
  pool: Pool,
  run: {
    tenantId: number
    postId: number
    postSlug: string | null
    postTitle: string | null
    granularity: string
    lens: string
    status: 'done' | 'empty' | 'error'
    model: string
    inputTokens: number
    outputTokens: number
    error?: string | null
    facts: Array<ExtractedFact & { sourceUrl: string | null }>
  },
): Promise<number> {
  // Re-running the same (post, granularity) replaces its facts; other granularities stay (additive ledger).
  await pool.query(`DELETE FROM "chronicle_facts" WHERE "post_id" = $1 AND "granularity" = $2`, [run.postId, run.granularity])
  let inserted = 0
  for (const f of run.facts) {
    const r = await pool.query(
      `INSERT INTO "chronicle_facts"
         ("tenant_id","post_id","post_slug","post_title","granularity","time_key","time_sort","time_precision","time_basis",
          "place_name","place_slug","lat","lng","entities","kind","fact","quote","start_sec","source_url","fact_hash")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,$18,$19,$20)
       ON CONFLICT DO NOTHING`,
      [
        run.tenantId, run.postId, run.postSlug, run.postTitle, run.granularity,
        f.time.timeKey, f.time.timeSort, f.time.precision, f.basis,
        f.placeName, f.placeSlug, f.lat, f.lng, JSON.stringify(f.entities), f.kind, f.fact, f.quote, f.startSec, f.sourceUrl,
        factHash(run.tenantId, run.postId, f.time.timeKey, f.fact),
      ],
    )
    inserted += r.rowCount || 0
  }
  await pool.query(
    `INSERT INTO "chronicle_runs" ("tenant_id","post_id","granularity","lens","status","facts_count","model","input_tokens","output_tokens","error")
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     ON CONFLICT ("post_id","granularity") DO UPDATE SET
       "lens" = EXCLUDED."lens", "status" = EXCLUDED."status", "facts_count" = EXCLUDED."facts_count",
       "model" = EXCLUDED."model", "input_tokens" = EXCLUDED."input_tokens", "output_tokens" = EXCLUDED."output_tokens",
       "error" = EXCLUDED."error", "updated_at" = now()`,
    [run.tenantId, run.postId, run.granularity, run.lens, run.status, inserted, run.model, run.inputTokens, run.outputTokens, run.error ?? null],
  )
  return inserted
}

export async function loadFacts(
  pool: Pool,
  tenantId: number,
  opts: { from?: string | null; to?: string | null; place?: string | null; granularity?: string | null; limit?: number } = {},
): Promise<LedgerFactRow[]> {
  const where = [`"tenant_id" = $1`]
  const params: unknown[] = [tenantId]
  if (opts.from) {
    params.push(opts.from)
    where.push(`"time_sort" >= $${params.length}`)
  }
  if (opts.to) {
    params.push(`${opts.to}~`) // '~' sorts after digits/dashes → inclusive prefix upper bound
    where.push(`"time_sort" <= $${params.length}`)
  }
  if (opts.place) {
    params.push(opts.place)
    where.push(`"place_slug" = $${params.length}`)
  }
  if (opts.granularity) {
    params.push(opts.granularity)
    where.push(`"granularity" = $${params.length}`)
  }
  params.push(Math.min(Math.max(opts.limit || 5000, 1), 20000))
  const res = await pool.query(
    `SELECT * FROM "chronicle_facts" WHERE ${where.join(' AND ')}
      ORDER BY "time_sort" ASC, "post_id" ASC, "start_sec" ASC NULLS LAST LIMIT $${params.length}`,
    params,
  )
  return res.rows.map(rowToFact)
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToFact(r: any): LedgerFactRow {
  return {
    id: Number(r.id),
    postId: Number(r.post_id),
    postSlug: r.post_slug,
    postTitle: r.post_title,
    granularity: r.granularity,
    timeKey: r.time_key,
    timeSort: r.time_sort,
    basis: r.time_basis,
    placeName: r.place_name,
    placeSlug: r.place_slug,
    lat: r.lat === null ? null : Number(r.lat),
    lng: r.lng === null ? null : Number(r.lng),
    entities: Array.isArray(r.entities) ? r.entities : [],
    kind: r.kind,
    fact: r.fact,
    quote: r.quote,
    startSec: r.start_sec === null ? null : Number(r.start_sec),
    sourceUrl: r.source_url,
  }
}

export async function loadDocuments(
  pool: Pool,
  tenantId: number,
  style: string,
): Promise<Array<{ scopeKey: string; title: string | null; markdown: string; updatedAt: string }>> {
  const res = await pool.query(
    `SELECT "scope_key", "title", "markdown", "updated_at" FROM "chronicle_documents"
      WHERE "tenant_id" = $1 AND "style" = $2
      ORDER BY CASE WHEN "scope_key" = 'undated' THEN 1 ELSE 0 END, "scope_key" ASC`,
    [tenantId, style],
  )
  return res.rows.map((r) => ({ scopeKey: r.scope_key, title: r.title, markdown: r.markdown, updatedAt: String(r.updated_at) }))
}

export async function saveDocument(
  pool: Pool,
  d: {
    tenantId: number
    scopeKey: string
    style: string
    title: string | null
    markdown: string
    factCount: number
    citedFactIds: number[]
    model: string
    inputTokens: number
    outputTokens: number
  },
): Promise<void> {
  await pool.query(
    `INSERT INTO "chronicle_documents" ("tenant_id","scope_key","style","title","markdown","fact_count","cited_fact_ids","model","input_tokens","output_tokens")
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10)
     ON CONFLICT ("tenant_id","scope_key","style") DO UPDATE SET
       "title" = EXCLUDED."title", "markdown" = EXCLUDED."markdown", "fact_count" = EXCLUDED."fact_count",
       "cited_fact_ids" = EXCLUDED."cited_fact_ids", "model" = EXCLUDED."model",
       "input_tokens" = EXCLUDED."input_tokens", "output_tokens" = EXCLUDED."output_tokens", "updated_at" = now()`,
    [d.tenantId, d.scopeKey, d.style, d.title, d.markdown, d.factCount, JSON.stringify(d.citedFactIds), d.model, d.inputTokens, d.outputTokens],
  )
}

export async function chronicleStatus(pool: Pool, tenantId: number) {
  const [posts, runs, facts, docs] = await Promise.all([
    pool.query(
      `SELECT count(DISTINCT "post_id")::int AS posts, coalesce(sum(length("content")),0)::bigint AS chars
         FROM "post_transcript_chunks" WHERE "tenant_id" = $1`,
      [tenantId],
    ),
    pool.query(
      `SELECT "granularity", "status", count(*)::int AS n, sum("input_tokens")::bigint AS inp, sum("output_tokens")::bigint AS outp
         FROM "chronicle_runs" WHERE "tenant_id" = $1 GROUP BY 1, 2 ORDER BY 1, 2`,
      [tenantId],
    ),
    pool.query(
      `SELECT count(*)::int AS n, count(DISTINCT "time_key")::int AS time_keys, count(DISTINCT "place_slug")::int AS places,
              min(NULLIF("time_sort", '9999-99-99')) AS earliest, max(NULLIF("time_sort", '9999-99-99')) AS latest
         FROM "chronicle_facts" WHERE "tenant_id" = $1`,
      [tenantId],
    ),
    pool.query(
      `SELECT "style", count(*)::int AS n, sum("input_tokens")::bigint AS inp, sum("output_tokens")::bigint AS outp
         FROM "chronicle_documents" WHERE "tenant_id" = $1 GROUP BY 1`,
      [tenantId],
    ),
  ])
  return {
    transcriptPosts: posts.rows[0]?.posts ?? 0,
    transcriptChars: Number(posts.rows[0]?.chars ?? 0),
    runs: runs.rows.map((r) => ({ granularity: r.granularity, status: r.status, count: r.n, inputTokens: Number(r.inp || 0), outputTokens: Number(r.outp || 0) })),
    facts: facts.rows[0] || {},
    documents: docs.rows.map((r) => ({ style: r.style, count: r.n, inputTokens: Number(r.inp || 0), outputTokens: Number(r.outp || 0) })),
  }
}

// ─── Per-tenant Extraction & Report Template (SettingService, zero migrations) ───

const TEMPLATE_SCOPE = (tenantId: number) => ({
  entityName: 'Chronicle',
  entityId: String(tenantId),
  tenantId,
})

export async function loadTenantTemplate(payload: Payload, tenantId: number): Promise<ChronicleTemplate> {
  try {
    const raw = await getSetting(payload, TEMPLATE_SCOPE(tenantId), 'template')
    if (!raw) return normalizeChronicleTemplate(null)
    return normalizeChronicleTemplate(JSON.parse(raw))
  } catch {
    return normalizeChronicleTemplate(null)
  }
}

export async function saveTenantTemplate(
  payload: Payload,
  tenantId: number,
  input: unknown,
): Promise<ChronicleTemplate> {
  const normalized = normalizeChronicleTemplate(input)
  await setSetting(payload, TEMPLATE_SCOPE(tenantId), 'template', JSON.stringify(normalized), {
    isPrivate: false,
  })
  return normalized
}

// ─── Fact Curation (Edit / Delete) ──────────────────────────────────────────

export async function updateFact(
  pool: Pool,
  tenantId: number,
  factId: number,
  patch: { fact?: string; date?: string | null; placeName?: string | null; quote?: string | null },
): Promise<LedgerFactRow | null> {
  const cur = await pool.query(
    `SELECT * FROM "chronicle_facts" WHERE "id" = $1 AND "tenant_id" = $2 LIMIT 1`,
    [factId, tenantId],
  )
  const existing = cur.rows[0]
  if (!existing) return null

  const nextFact =
    typeof patch.fact === 'string' && patch.fact.trim().length >= 4
      ? patch.fact.replace(/\s+/g, ' ').trim().slice(0, 500)
      : String(existing.fact)
  const nextTime =
    patch.date !== undefined
      ? normalizeTime(patch.date)
      : {
          timeKey: String(existing.time_key),
          timeSort: String(existing.time_sort),
          precision: String(existing.time_precision),
        }
  const nextPlaceName =
    patch.placeName !== undefined
      ? patch.placeName && patch.placeName.trim()
        ? patch.placeName.trim().slice(0, 160)
        : null
      : existing.place_name
  const nextPlaceSlug = nextPlaceName ? slugify(nextPlaceName) || null : null
  const nextQuote =
    patch.quote !== undefined
      ? patch.quote && patch.quote.trim()
        ? patch.quote.replace(/\s+/g, ' ').trim().slice(0, 300)
        : null
      : existing.quote

  const res = await pool.query(
    `UPDATE "chronicle_facts"
        SET "fact" = $1, "time_key" = $2, "time_sort" = $3, "time_precision" = $4,
            "place_name" = $5, "place_slug" = $6, "quote" = $7
      WHERE "id" = $8 AND "tenant_id" = $9
      RETURNING *`,
    [nextFact, nextTime.timeKey, nextTime.timeSort, nextTime.precision, nextPlaceName, nextPlaceSlug, nextQuote, factId, tenantId],
  )
  return res.rows[0] ? rowToFact(res.rows[0]) : null
}

export async function deleteFact(pool: Pool, tenantId: number, factId: number): Promise<boolean> {
  const res = await pool.query(
    `DELETE FROM "chronicle_facts" WHERE "id" = $1 AND "tenant_id" = $2`,
    [factId, tenantId],
  )
  return (res.rowCount || 0) > 0
}

export async function listTenantsWithPendingTranscripts(pool: Pool, granularity = 'medium'): Promise<number[]> {
  const res = await pool.query(
    `SELECT DISTINCT c."tenant_id"
       FROM "post_transcript_chunks" c
       LEFT JOIN "chronicle_runs" r ON r."post_id" = c."post_id" AND r."granularity" = $1
      WHERE c."tenant_id" IS NOT NULL AND r."id" IS NULL
      ORDER BY c."tenant_id" ASC
      LIMIT 20`,
    [granularity],
  )
  return res.rows.map((r) => Number(r.tenant_id)).filter((n) => Number.isInteger(n) && n > 0)
}
