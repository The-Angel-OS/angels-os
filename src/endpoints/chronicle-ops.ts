/**
 * The Chronicler — batch & studio endpoints
 * (YouTube transcripts → Enhanced Post Reports + Time+Geo Fact Ledger → Timeline → Book)
 *
 *   GET  /api/provision-ops/chronicle/status?tenant=<slug|id>
 *   POST /api/provision-ops/chronicle/map?tenant=&limit=6&granularity=medium&lens=memoir&concurrency=3[&dryRun=1][&retryErrors=1][&postIds=1,2]
 *   POST /api/provision-ops/chronicle/report?tenant=&limit=3&concurrency=2[&dryRun=1][&retryErrors=1][&force=1][&postIds=1,2]
 *   GET  /api/provision-ops/chronicle/timeline?tenant=&format=md|json[&from=1990][&to=1999][&place=<slug>]
 *   POST /api/provision-ops/chronicle/compose?tenant=&period=year|decade|month&style=memoir|chronicle|history&limit=2[&force=1][&dryRun=1][&scopes=1998,1999]
 *   GET  /api/provision-ops/chronicle/document?tenant=&style=memoir&format=md|json
 *   GET  /api/provision-ops/chronicle/template?tenant=<slug|id>
 *   POST /api/provision-ops/chronicle/template?tenant=<slug|id>
 *   POST /api/provision-ops/chronicle/fact?tenant=<slug|id>
 *   POST /api/provision-ops/chronicle/cron-tick
 *
 * Auth: super_admin, CRON_SECRET, or tenant_admin/tenant_manager for their own tenant.
 * Errors report to the universal error stack (`logError` → `application-logs` + AI Bus `errors`).
 */
import type { PayloadHandler, PayloadRequest, Where } from 'payload'
import {
  CHRONICLE_PRESETS,
  GRANULARITY_MAX_FACTS,
  buildComposePrompt,
  buildLedger,
  buildMapPrompt,
  buildReportPrompt,
  buildTranscriptWindows,
  estimateCostUsd,
  isComposeStyle,
  isGranularity,
  isLens,
  linkCitations,
  markdownToLexicalReport,
  parseMapResponse,
  renderTimelineMarkdown,
  resolveReportTimestamps,
  scopeKeyFor,
  withTimestamp,
  type ExtractedFact,
  type LedgerFactRow,
} from '@/lib/chronicler/chronicler'
import { callGemini, chroniclerModel } from '@/lib/chronicler/gemini'
import {
  chronicleStatus,
  deleteFact,
  ensureChronicleTables,
  getPool,
  listTenantsWithPendingTranscripts,
  loadChunks,
  loadDocuments,
  loadFacts,
  loadTenantTemplate,
  saveDocument,
  saveRunWithFacts,
  saveTenantTemplate,
  selectPendingPosts,
  updateFact,
} from '@/lib/chronicler/store'
import { logError } from '@/utilities/logError'

function hasCronOrSuperAdmin(req: PayloadRequest): boolean {
  const url = new URL(req.url || '', 'http://localhost')
  const secret = process.env.CRON_SECRET
  const key = url.searchParams.get('key')
  const authHeader = req.headers?.get('authorization') || ''
  const roles = ((req.user as { roles?: string[] } | null)?.roles || []) as string[]
  if (roles.includes('super_admin')) return true
  return Boolean(secret && (key === secret || authHeader === `Bearer ${secret}`))
}

async function canManageTenant(req: PayloadRequest, tenantId: number): Promise<boolean> {
  if (hasCronOrSuperAdmin(req)) return true
  if (!req.user) return false
  const roles = ((req.user as { roles?: string[] }).roles || []) as string[]
  if (roles.includes('admin')) return true
  try {
    const memberships = await req.payload.find({
      collection: 'tenant-memberships',
      where: {
        and: [
          { user: { equals: req.user.id } },
          { tenant: { equals: tenantId } },
          { status: { equals: 'active' } },
          { role: { in: ['tenant_admin', 'tenant_manager'] } },
        ],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    return memberships.docs.length > 0
  } catch {
    return false
  }
}

async function resolveTenant(req: PayloadRequest, raw: string | null): Promise<{ id: number; name: string; slug: string } | null> {
  if (!raw) return null
  const where: Where = /^\d+$/.test(raw) ? { id: { equals: Number(raw) } } : { slug: { equals: raw } }
  const res = await req.payload.find({ collection: 'tenants', where, limit: 1, depth: 0, overrideAccess: true })
  const t = res.docs[0] as { id: number; name?: string; slug?: string } | undefined
  return t ? { id: Number(t.id), name: t.name || t.slug || `Tenant ${t.id}`, slug: t.slug || String(t.id) } : null
}

type Ctx = { url: URL; tenant: { id: number; name: string; slug: string }; pool: ReturnType<typeof getPool> }

function guard(routeName: string, fn: (req: PayloadRequest, ctx: Ctx) => Promise<Response>): PayloadHandler {
  return async (req) => {
    const url = new URL(req.url || '', 'http://localhost')
    let resolvedTenantId: number | undefined
    try {
      const tenant = await resolveTenant(req, url.searchParams.get('tenant'))
      if (!tenant) {
        if (!hasCronOrSuperAdmin(req) && !req.user) {
          return Response.json({ error: 'Authentication required' }, { status: 401 })
        }
        return Response.json({ error: 'Unknown or missing ?tenant=<slug|id>' }, { status: 400 })
      }
      resolvedTenantId = tenant.id
      const allowed = await canManageTenant(req, tenant.id)
      if (!allowed) {
        return Response.json({ error: 'Portal manager, super_admin, or valid key required' }, { status: 403 })
      }
      const pool = getPool(req.payload)
      await ensureChronicleTables(pool)
      return await fn(req, { url, tenant, pool })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const stack = err instanceof Error ? err.stack : undefined
      await logError({
        source: `chronicle-ops/${routeName}`,
        message: msg,
        details: stack,
        statusCode: 500,
        url: req.url || undefined,
        userId: req.user?.id,
        tenantId: resolvedTenantId ?? 1,
      })
      return Response.json({ error: msg }, { status: 500 })
    }
  }
}

function intParam(url: URL, name: string, def: number, min: number, max: number): number {
  const n = parseInt(url.searchParams.get(name) || '', 10)
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : def
}

async function runPool<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        results[i] = await fn(items[i])
      }
    }),
  )
  return results
}

// ─── STATUS ─────────────────────────────────────────────────────────────────

export const chronicleStatusHandler = guard('status', async (req, { tenant, pool }) => {
  const [s, template] = await Promise.all([
    chronicleStatus(pool, tenant.id),
    loadTenantTemplate(req.payload, tenant.id),
  ])
  const inp = s.runs.reduce((a, r) => a + r.inputTokens, 0) + s.documents.reduce((a, d) => a + d.inputTokens, 0)
  const out = s.runs.reduce((a, r) => a + r.outputTokens, 0) + s.documents.reduce((a, d) => a + d.outputTokens, 0)
  return Response.json({
    tenant,
    model: chroniclerModel(),
    template,
    ...s,
    spend: { inputTokens: inp, outputTokens: out, estUsd: estimateCostUsd(inp, out) },
    fullMapEstimate: {
      inputTokens: Math.round(s.transcriptChars / 4),
      estUsdMedium: estimateCostUsd(s.transcriptChars / 4 + s.transcriptPosts * 900, s.transcriptPosts * 1600),
    },
  })
})

// ─── TEMPLATE (GET / POST) ──────────────────────────────────────────────────

export const chronicleTemplateGetHandler = guard('template-get', async (req, { tenant }) => {
  const template = await loadTenantTemplate(req.payload, tenant.id)
  return Response.json({ tenant, template, presets: CHRONICLE_PRESETS })
})

export const chronicleTemplatePostHandler = guard('template-post', async (req, { tenant }) => {
  let body: Record<string, unknown> = {}
  try {
    body = (await req.json?.()) || {}
  } catch {
    body = {}
  }
  const saved = await saveTenantTemplate(req.payload, tenant.id, body.template ?? body)
  return Response.json({ ok: true, tenant, template: saved })
})

// ─── FACT CURATION (EDIT / DELETE) ──────────────────────────────────────────

export const chronicleFactHandler = guard('fact', async (req, { tenant, pool }) => {
  let body: Record<string, unknown> = {}
  try {
    body = (await req.json?.()) || {}
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }
  const action = String(body.action || 'update')
  const factId = Number(body.factId ?? body.id)
  if (!Number.isInteger(factId) || factId <= 0) {
    return Response.json({ error: 'Valid factId required' }, { status: 400 })
  }
  if (action === 'delete') {
    const deleted = await deleteFact(pool, tenant.id, factId)
    return Response.json({ ok: deleted, factId })
  }
  const updated = await updateFact(pool, tenant.id, factId, {
    fact: typeof body.fact === 'string' ? body.fact : undefined,
    date: body.date !== undefined ? (body.date === null ? null : String(body.date)) : undefined,
    placeName: body.placeName !== undefined ? (body.placeName === null ? null : String(body.placeName)) : undefined,
    quote: body.quote !== undefined ? (body.quote === null ? null : String(body.quote)) : undefined,
  })
  if (!updated) return Response.json({ error: 'Fact not found' }, { status: 404 })
  return Response.json({ ok: true, fact: updated })
})

// ─── MAP ────────────────────────────────────────────────────────────────────

export const chronicleMapHandler = guard('map', async (req, { url, tenant, pool }) => {
  const template = await loadTenantTemplate(req.payload, tenant.id)
  const granularity = url.searchParams.get('granularity') || 'medium'
  const lens = url.searchParams.get('lens') || template.lens || 'memoir'
  if (!isGranularity(granularity)) return Response.json({ error: 'granularity must be coarse|medium|deep' }, { status: 400 })
  if (!isLens(lens)) return Response.json({ error: 'lens must be memoir|history' }, { status: 400 })
  const limit = intParam(url, 'limit', 6, 1, 25)
  const concurrency = intParam(url, 'concurrency', 3, 1, 6)
  const dryRun = url.searchParams.get('dryRun') === '1'
  const retryErrors = url.searchParams.get('retryErrors') === '1'
  const model = url.searchParams.get('model')
  const postIds = (url.searchParams.get('postIds') || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0)

  const pending = await selectPendingPosts(pool, tenant.id, granularity, limit, retryErrors, postIds)
  if (dryRun) {
    const inp = pending.reduce((a, p) => a + p.chars / 4 + 900, 0)
    const out = pending.length * Math.min(GRANULARITY_MAX_FACTS[granularity], template.maxFactsPerVideo) * 80
    return Response.json({ dryRun: true, tenant, granularity, lens, pending, estUsd: estimateCostUsd(inp, out) })
  }
  if (!pending.length) return Response.json({ tenant, granularity, processed: 0, done: true, results: [] })

  const meta = await req.payload.find({
    collection: 'posts',
    where: { id: { in: pending.map((p) => p.postId) } },
    limit: pending.length,
    depth: 0,
    overrideAccess: true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    select: { title: true, slug: true, publishedOn: true, sourceUrl: true } as any,
  })
  const metaById = new Map(
    (meta.docs as Array<{ id: number; title?: string; slug?: string; publishedOn?: string; sourceUrl?: string }>).map((d) => [Number(d.id), d]),
  )
  const max = Math.min(GRANULARITY_MAX_FACTS[granularity], template.maxFactsPerVideo)

  const results = await runPool(pending, concurrency, async (p) => {
    const m = metaById.get(p.postId)
    const title = m?.title || p.title || `Post ${p.postId}`
    const slug = m?.slug || p.slug || null
    let inputTokens = 0
    let outputTokens = 0
    let usedModel = chroniclerModel(model)
    try {
      const chunks = await loadChunks(pool, p.postId)
      const videoUrl = m?.sourceUrl || chunks.find((c) => c.videoUrl)?.videoUrl || null
      const windows = buildTranscriptWindows(chunks)
      const facts: Array<ExtractedFact & { sourceUrl: string | null }> = []
      for (let w = 0; w < windows.length; w++) {
        const r = await callGemini({
          json: true,
          model,
          prompt: buildMapPrompt({
            channelName: tenant.name,
            videoTitle: title,
            publishedOn: m?.publishedOn ? String(m.publishedOn).slice(0, 10) : null,
            videoUrl,
            transcript: windows[w],
            granularity,
            lens,
            template,
            windowLabel: windows.length > 1 ? `${w + 1} of ${windows.length}` : undefined,
          }),
        })
        inputTokens += r.inputTokens
        outputTokens += r.outputTokens
        usedModel = r.model
        for (const f of parseMapResponse(r.text, max)) facts.push({ ...f, sourceUrl: withTimestamp(videoUrl, f.startSec) })
      }
      const capped = facts.slice(0, max * Math.min(windows.length, 3))
      const inserted = await saveRunWithFacts(pool, {
        tenantId: tenant.id, postId: p.postId, postSlug: slug, postTitle: title, granularity, lens,
        status: capped.length ? 'done' : 'empty', model: usedModel, inputTokens, outputTokens, facts: capped,
      })
      return { postId: p.postId, title, status: capped.length ? 'done' : 'empty', facts: inserted, inputTokens, outputTokens }
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500)
      await logError({
        source: 'chronicle-ops/map',
        message: `Post #${p.postId} (${title}): ${msg}`,
        details: err instanceof Error ? err.stack : undefined,
        tenantId: tenant.id,
      })
      await saveRunWithFacts(pool, {
        tenantId: tenant.id, postId: p.postId, postSlug: slug, postTitle: title, granularity, lens,
        status: 'error', model: usedModel, inputTokens, outputTokens, error: msg, facts: [],
      }).catch(() => undefined)
      return { postId: p.postId, title, status: 'error', facts: 0, inputTokens, outputTokens, error: msg }
    }
  })

  const inp = results.reduce((a, r) => a + r.inputTokens, 0)
  const out = results.reduce((a, r) => a + r.outputTokens, 0)
  return Response.json({
    tenant, granularity, lens, processed: results.length, done: false,
    facts: results.reduce((a, r) => a + r.facts, 0),
    errors: results.filter((r) => r.status === 'error').length,
    spend: { inputTokens: inp, outputTokens: out, estUsd: estimateCostUsd(inp, out) },
    results,
  })
})

// ─── ENHANCED POST REPORT (Transcript → Complete Editorial Report on Post) ──

export const chronicleReportHandler = guard('report', async (req, { url, tenant, pool }) => {
  const template = await loadTenantTemplate(req.payload, tenant.id)
  const limit = intParam(url, 'limit', 3, 1, 10)
  const concurrency = intParam(url, 'concurrency', 2, 1, 4)
  const dryRun = url.searchParams.get('dryRun') === '1'
  const retryErrors = url.searchParams.get('retryErrors') === '1'
  const force = url.searchParams.get('force') === '1'
  const model = url.searchParams.get('model')
  const postIds = (url.searchParams.get('postIds') || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0)

  const pending = await selectPendingPosts(pool, tenant.id, 'report', limit, retryErrors || force, postIds)
  if (dryRun) {
    const inp = pending.reduce((a, p) => a + p.chars / 4 + 900, 0)
    const out = pending.length * 1400
    return Response.json({ dryRun: true, tenant, pending, estUsd: estimateCostUsd(inp, out) })
  }
  if (!pending.length) return Response.json({ tenant, processed: 0, done: true, results: [] })

  const results = await runPool(pending, concurrency, async (p) => {
    let inputTokens = 0
    let outputTokens = 0
    let usedModel = chroniclerModel(model)
    try {
      const post = (await req.payload.findByID({
        collection: 'posts',
        id: p.postId,
        depth: 0,
        overrideAccess: true,
      })) as unknown as {
        id: number
        title?: string
        slug?: string
        publishedOn?: string
        sourceUrl?: string
        layout?: Array<{ blockType?: string; blockName?: string; [k: string]: unknown }>
      } | null
      if (!post) throw new Error(`Post #${p.postId} not found`)
      const title = post.title || p.title || `Post ${p.postId}`
      const slug = post.slug || p.slug || null
      const chunks = await loadChunks(pool, p.postId)
      if (!chunks.length) throw new Error('No transcript chunks found')
      const videoUrl = post.sourceUrl || chunks.find((c) => c.videoUrl)?.videoUrl || null
      const windows = buildTranscriptWindows(chunks, 85_000)

      const r = await callGemini({
        json: false,
        model,
        temperature: 0.45,
        maxOutputTokens: 4096,
        prompt: buildReportPrompt({
          channelName: tenant.name,
          videoTitle: title,
          publishedOn: post.publishedOn ? String(post.publishedOn).slice(0, 10) : null,
          videoUrl,
          transcript: windows[0],
          template,
        }),
      })
      inputTokens = r.inputTokens
      outputTokens = r.outputTokens
      usedModel = r.model

      const resolvedMd = template.includeTimestampLinks
        ? resolveReportTimestamps(r.text, videoUrl)
        : resolveReportTimestamps(r.text, null)
      const lexical = markdownToLexicalReport(resolvedMd)

      const existingLayout = Array.isArray(post.layout) ? post.layout : []
      const reportBlock = {
        blockType: 'content',
        blockName: 'chronicle-report',
        columns: [{ size: 'full', richText: lexical }],
      }
      const existingIdx = existingLayout.findIndex((b) => b?.blockName === 'chronicle-report')
      const nextLayout =
        existingIdx >= 0
          ? existingLayout.map((b, i) => (i === existingIdx ? reportBlock : b))
          : [reportBlock, ...existingLayout]

      await req.payload.update({
        collection: 'posts',
        id: p.postId,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        data: { layout: nextLayout } as any,
        overrideAccess: true,
        context: { disableTranscriptIndex: true },
      })

      await saveRunWithFacts(pool, {
        tenantId: tenant.id,
        postId: p.postId,
        postSlug: slug,
        postTitle: title,
        granularity: 'report',
        lens: template.lens,
        status: 'done',
        model: usedModel,
        inputTokens,
        outputTokens,
        facts: [],
      })
      return { postId: p.postId, title, slug, status: 'done', chars: resolvedMd.length, inputTokens, outputTokens }
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500)
      await logError({
        source: 'chronicle-ops/report',
        message: `Enhanced report failed for Post #${p.postId}: ${msg}`,
        details: err instanceof Error ? err.stack : undefined,
        tenantId: tenant.id,
      })
      await saveRunWithFacts(pool, {
        tenantId: tenant.id,
        postId: p.postId,
        postSlug: p.slug,
        postTitle: p.title,
        granularity: 'report',
        lens: template.lens,
        status: 'error',
        model: usedModel,
        inputTokens,
        outputTokens,
        error: msg,
        facts: [],
      }).catch(() => undefined)
      return { postId: p.postId, title: p.title || `Post ${p.postId}`, status: 'error', inputTokens, outputTokens, error: msg }
    }
  })

  const inp = results.reduce((a, r) => a + r.inputTokens, 0)
  const out = results.reduce((a, r) => a + r.outputTokens, 0)
  return Response.json({
    tenant,
    processed: results.length,
    done: false,
    errors: results.filter((r) => r.status === 'error').length,
    spend: { inputTokens: inp, outputTokens: out, estUsd: estimateCostUsd(inp, out) },
    results,
  })
})

// ─── TIMELINE ───────────────────────────────────────────────────────────────

export const chronicleTimelineHandler = guard('timeline', async (_req, { url, tenant, pool }) => {
  const facts = await loadFacts(pool, tenant.id, {
    from: url.searchParams.get('from'),
    to: url.searchParams.get('to'),
    place: url.searchParams.get('place'),
    granularity: url.searchParams.get('granularity'),
    limit: intParam(url, 'limit', 20000, 1, 20000),
  })
  const ledger = buildLedger(facts)
  if (url.searchParams.get('format') === 'md') {
    return new Response(renderTimelineMarkdown(ledger, `${tenant.name} — Timeline`), {
      headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
    })
  }
  return Response.json({ tenant, factCount: facts.length, entryCount: ledger.length, ledger })
})

// ─── COMPOSE ────────────────────────────────────────────────────────────────

const MAX_FACTS_PER_CHAPTER = 600

export const chronicleComposeHandler = guard('compose', async (_req, { url, tenant, pool }) => {
  const period = (url.searchParams.get('period') || 'year') as 'year' | 'decade' | 'month'
  if (!['year', 'decade', 'month'].includes(period)) return Response.json({ error: 'period must be year|decade|month' }, { status: 400 })
  const style = url.searchParams.get('style') || 'memoir'
  if (!isComposeStyle(style)) return Response.json({ error: 'style must be memoir|chronicle|history' }, { status: 400 })
  const limit = intParam(url, 'limit', 2, 1, 10)
  const minFacts = intParam(url, 'minFacts', 3, 1, 100)
  const force = url.searchParams.get('force') === '1'
  const dryRun = url.searchParams.get('dryRun') === '1'
  const model = url.searchParams.get('model')
  const only = new Set((url.searchParams.get('scopes') || '').split(',').map((s) => s.trim()).filter(Boolean))

  // Dedupe identical facts (same text in same timeKey) before bucketing.
  const all = await loadFacts(pool, tenant.id, { limit: 20000 })
  const seen = new Set<string>()
  const byScope = new Map<string, LedgerFactRow[]>()
  for (const f of all) {
    const k = `${f.timeKey}|${f.fact.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()}`
    if (seen.has(k)) continue
    seen.add(k)
    const scope = scopeKeyFor(f.timeSort, period)
    if (!byScope.has(scope)) byScope.set(scope, [])
    byScope.get(scope)!.push(f)
  }
  const existing = new Set((await loadDocuments(pool, tenant.id, style)).map((d) => d.scopeKey))
  const scopes = [...byScope.keys()]
    .filter((s) => (only.size ? only.has(s) : true))
    .filter((s) => force || !existing.has(s))
    .filter((s) => byScope.get(s)!.length >= minFacts)
    .sort((a, b) => (a === 'undated' ? 1 : b === 'undated' ? -1 : a.localeCompare(b)))

  const batch = scopes.slice(0, limit)
  if (dryRun || !batch.length) {
    return Response.json({
      tenant, style, period, dryRun, done: !batch.length,
      pendingScopes: scopes.map((s) => ({ scope: s, facts: byScope.get(s)!.length })),
      skippedSmallScopes: [...byScope.entries()].filter(([, v]) => v.length < minFacts).map(([k, v]) => ({ scope: k, facts: v.length })),
    })
  }

  const results = []
  for (const scope of batch) {
    const facts = byScope.get(scope)!.slice(0, MAX_FACTS_PER_CHAPTER)
    try {
      const r = await callGemini({
        json: false,
        model,
        temperature: 0.6,
        maxOutputTokens: 6000,
        prompt: buildComposePrompt({ channelName: tenant.name, scopeKey: scope, style, facts }),
      })
      const linked = linkCitations(r.text, facts, scope)
      const title = /^##\s+(.+)$/m.exec(linked.markdown)?.[1]?.trim() || scope
      await saveDocument(pool, {
        tenantId: tenant.id, scopeKey: scope, style, title, markdown: linked.markdown,
        factCount: facts.length, citedFactIds: linked.citedFactIds, model: r.model,
        inputTokens: r.inputTokens, outputTokens: r.outputTokens,
      })
      results.push({
        scope, title, facts: facts.length, truncated: byScope.get(scope)!.length > MAX_FACTS_PER_CHAPTER,
        cited: linked.citedFactIds.length, estUsd: estimateCostUsd(r.inputTokens, r.outputTokens),
      })
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500)
      await logError({
        source: 'chronicle-ops/compose',
        message: `Compose failed for scope ${scope}: ${msg}`,
        details: err instanceof Error ? err.stack : undefined,
        tenantId: tenant.id,
      })
      results.push({ scope, error: msg })
    }
  }
  return Response.json({ tenant, style, period, processed: results.length, remaining: scopes.length - batch.length, done: false, results })
})

// ─── DOCUMENT (the book) ────────────────────────────────────────────────────

export const chronicleDocumentHandler = guard('document', async (_req, { url, tenant, pool }) => {
  const style = url.searchParams.get('style') || 'memoir'
  const docs = await loadDocuments(pool, tenant.id, style)
  if (url.searchParams.get('format') === 'json') return Response.json({ tenant, style, chapters: docs })
  const toc = docs.map((d, i) => `${i + 1}. ${d.title || d.scopeKey} (${d.scopeKey})`).join('\n')
  const body = docs.map((d) => d.markdown.trim()).join('\n\n---\n\n')
  const md = `# ${tenant.name} — The Chronicle\n\n*Compiled by The Chronicler from the channel's own words. Every footnote links to the exact moment in the source video.*\n\n## Contents\n\n${toc}\n\n---\n\n${body}\n`
  return new Response(md, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } })
})

// ─── CRON TICK (hands-free scheduled batcher) ───────────────────────────────

export const chronicleCronTickHandler: PayloadHandler = async (req) => {
  if (!hasCronOrSuperAdmin(req)) {
    return Response.json({ error: 'super_admin or valid key required' }, { status: 403 })
  }
  try {
    const pool = getPool(req.payload)
    await ensureChronicleTables(pool)
    const tenantIds = await listTenantsWithPendingTranscripts(pool, 'medium')
    if (!tenantIds.length) {
      return Response.json({ processed: 0, facts: 0, noop: true, message: 'All transcripts mapped' })
    }
    const targetTenantId = tenantIds[0]
    const subReq = Object.create(req) as PayloadRequest
    Object.assign(subReq, {
      url: `http://localhost/api/provision-ops/chronicle/map?tenant=${targetTenantId}&limit=4&concurrency=2&granularity=medium`,
    })
    return await chronicleMapHandler(subReq)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    await logError({
      source: 'chronicle-ops/cron-tick',
      message: msg,
      details: err instanceof Error ? err.stack : undefined,
      statusCode: 500,
      tenantId: 1,
    })
    return Response.json({ error: msg }, { status: 500 })
  }
}
