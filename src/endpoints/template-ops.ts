import type { PayloadHandler, PayloadRequest } from 'payload'
import crypto from 'crypto'

import { canManagePortal } from '@/utilities/canManagePortal'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { normalizeParentId } from '@/utilities/pageTree'

/**
 * Oqtane Management Suite #21.7 — Site Templates / Clone Portal Blueprint API
 *
 * Built alongside Angel OS Article VI Suitcase endpoints:
 *   POST /api/template-ops/export — Export current portal's page tree + blocks + spaces + channels
 *   POST /api/template-ops/apply  — Stamp a Site Blueprint into the current portal (idempotent by slug)
 *
 * Security invariants:
 *   - Requires authenticated `canManagePortal(payload, user, tenantId)`.
 *   - Exports NEVER include private secrets, payment keys, orders, or user PII.
 *   - Applies are strictly pinned to the caller's resolved `tenantId`.
 */

export interface BlueprintPage {
  title: string
  slug: string
  parentSlug: string | null
  navOrder: number | null
  showInNav: boolean
  navLabel: string | null
  access: string
  _status: 'published' | 'draft'
  hero?: unknown
  layout?: unknown[]
}

export interface BlueprintSpace {
  name: string
  slug: string
  description?: string | null
  channels: Array<{ name: string; slug: string; type?: string }>
}

export interface BlueprintConnector {
  name: string
  type: string
  enabled: boolean
  config: Record<string, unknown>
}

export interface BlueprintScheduledJob {
  jobId: string
  schedule: string
  enabled: boolean
  connectorType?: string
}

export interface PortalBlueprint {
  schemaVersion: 'angel-os-blueprint/v1'
  exportedAt: string
  sourcePortal: { name: string; slug: string }
  checksum: string
  pages: BlueprintPage[]
  spaces: BlueprintSpace[]
  connectors?: BlueprintConnector[]
  scheduledJobs?: BlueprintScheduledJob[]
}

const SECRET_CONFIG_KEY_RE = /secret|token|password|apikey|api_key|private|credential|cookie/i

export function sanitizeConnectorConfig(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {}
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (SECRET_CONFIG_KEY_RE.test(k)) continue
    out[k] = v
  }
  return out
}

export function derivePortalScheduledJobs(connectors: BlueprintConnector[]): BlueprintScheduledJob[] {
  const jobs: BlueprintScheduledJob[] = []
  if (connectors.some((c) => c.type === 'youtube_channel' && c.enabled)) {
    jobs.push({
      jobId: 'youtube-poll',
      schedule: '0 7 * * * *',
      enabled: true,
      connectorType: 'youtube_channel',
    })
  }
  if (connectors.some((c) => c.type === 'email_inbound' && c.enabled)) {
    jobs.push({
      jobId: 'email-poll',
      schedule: 'manual',
      enabled: true,
      connectorType: 'email_inbound',
    })
  }
  return jobs
}

async function requireManagerAndTenant(
  req: PayloadRequest,
): Promise<{ tenantId: number | string } | Response> {
  if (!req.user?.id) {
    return Response.json({ message: 'Authentication required.' }, { status: 401 })
  }
  const { tenantId } = await resolveTenantFromHeaders()
  if (!tenantId) {
    return Response.json({ message: 'No portal context for this request.' }, { status: 400 })
  }
  const allowed = await canManagePortal(req.payload, req.user, tenantId)
  if (!allowed) {
    return Response.json({ message: 'Portal manager permission required.' }, { status: 403 })
  }
  return { tenantId }
}

export const templateExportHandler: PayloadHandler = async (req: PayloadRequest) => {
  const ctx = await requireManagerAndTenant(req)
  if (ctx instanceof Response) return ctx

  const [tenantDoc, pagesRes, spacesRes, channelsRes, connectorsRes] = await Promise.all([
    req.payload.findByID({
      collection: 'tenants',
      id: ctx.tenantId,
      depth: 0,
      overrideAccess: true,
      req,
    }),
    req.payload.find({
      collection: 'pages',
      where: { tenant: { equals: ctx.tenantId } },
      limit: 500,
      depth: 0,
      sort: 'navOrder',
      overrideAccess: true,
      req,
    }),
    req.payload.find({
      collection: 'spaces',
      where: { tenant: { equals: ctx.tenantId } },
      limit: 100,
      depth: 0,
      overrideAccess: true,
      req,
    }),
    req.payload.find({
      collection: 'channels',
      where: { tenant: { equals: ctx.tenantId } },
      limit: 500,
      depth: 0,
      overrideAccess: true,
      req,
    }),
    req.payload
      .find({
        collection: 'connectors',
        where: { tenant: { equals: ctx.tenantId } },
        limit: 100,
        depth: 0,
        overrideAccess: true,
        req,
      })
      .catch(() => ({ docs: [] })),
  ])

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pageDocs = (pagesRes.docs || []) as any[]
  const slugById = new Map<string, string>()
  for (const p of pageDocs) {
    if (p.id != null && p.slug) slugById.set(String(p.id), String(p.slug))
  }

  const pages: BlueprintPage[] = pageDocs
    .filter((p) => Boolean(p.slug))
    .map((p) => {
      const pid = normalizeParentId(p.parent)
      return {
        title: String(p.title || p.slug),
        slug: String(p.slug),
        parentSlug: pid ? slugById.get(pid) ?? null : null,
        navOrder: typeof p.navOrder === 'number' ? p.navOrder : null,
        showInNav: p.showInNav !== false,
        navLabel: p.navLabel ? String(p.navLabel) : null,
        access: String(p.access || 'public'),
        _status: p._status === 'published' ? 'published' : 'draft',
        hero: p.hero ?? undefined,
        layout: Array.isArray(p.layout) ? p.layout : [],
      }
    })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const channelDocs = (channelsRes.docs || []) as any[]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const spaces: BlueprintSpace[] = ((spacesRes.docs || []) as any[])
    .filter((s) => Boolean(s.slug))
    .map((s) => ({
      name: String(s.name || s.slug),
      slug: String(s.slug),
      description: s.description ? String(s.description) : null,
      channels: channelDocs
        .filter((c) => {
          const sid = typeof c.space === 'object' && c.space ? c.space.id : c.space
          return String(sid) === String(s.id) && !String(c.slug || '').startsWith('dm-') && !String(c.slug || '').startsWith('visitor-')
        })
        .map((c) => ({
          name: String(c.name || c.slug),
          slug: String(c.slug),
          type: c.type ? String(c.type) : 'general',
        })),
    }))

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const connectors: BlueprintConnector[] = ((connectorsRes?.docs || []) as any[])
    .filter((c) => Boolean(c?.type))
    .map((c) => ({
      name: String(c.name || c.type),
      type: String(c.type),
      enabled: c.enabled !== false,
      config: sanitizeConnectorConfig(c.config),
    }))

  const scheduledJobs = derivePortalScheduledJobs(connectors)

  const payloadBody = { pages, spaces, connectors, scheduledJobs }
  const checksum = crypto.createHash('sha256').update(JSON.stringify(payloadBody)).digest('hex')

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const t = tenantDoc as any
  const blueprint: PortalBlueprint = {
    schemaVersion: 'angel-os-blueprint/v1',
    exportedAt: new Date().toISOString(),
    sourcePortal: {
      name: String(t?.name || 'Portal'),
      slug: String(t?.slug || 'portal'),
    },
    checksum,
    pages,
    spaces,
    connectors,
    scheduledJobs,
  }

  return Response.json({ ok: true, blueprint })
}

export const templateApplyHandler: PayloadHandler = async (req: PayloadRequest) => {
  const ctx = await requireManagerAndTenant(req)
  if (ctx instanceof Response) return ctx

  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON request body.' }, { status: 400 })
  }

  const blueprint = body.blueprint as Partial<PortalBlueprint> | undefined
  if (!blueprint || !Array.isArray(blueprint.pages)) {
    return Response.json({ message: 'Valid `blueprint` object with `pages` array is required.' }, { status: 400 })
  }

  const overwriteExisting = body.overwriteExisting === true
  const tenantVal =
    typeof ctx.tenantId === 'string' && /^\d+$/.test(ctx.tenantId) ? Number(ctx.tenantId) : ctx.tenantId

  const existingPagesRes = await req.payload.find({
    collection: 'pages',
    where: { tenant: { equals: ctx.tenantId } },
    limit: 500,
    depth: 0,
    overrideAccess: true,
    req,
  })

  const idBySlug = new Map<string, string | number>()
  for (const doc of existingPagesRes.docs as Array<{ id: string | number; slug?: string }>) {
    if (doc.slug) idBySlug.set(doc.slug, doc.id)
  }

  let pagesCreated = 0
  let pagesUpdated = 0
  let pagesSkipped = 0

  // Pass 1: create or update pages without parent links
  for (const bp of blueprint.pages.slice(0, 100)) {
    if (!bp?.slug || !bp?.title) continue
    const existingId = idBySlug.get(bp.slug)
    const baseData: Record<string, unknown> = {
      tenant: tenantVal,
      title: String(bp.title).slice(0, 140),
      slug: String(bp.slug).trim(),
      navOrder: typeof bp.navOrder === 'number' ? bp.navOrder : null,
      showInNav: bp.showInNav !== false,
      navLabel: bp.navLabel ?? null,
      access: bp.access || 'public',
      _status: bp._status === 'published' ? 'published' : 'draft',
      ...(bp.hero ? { hero: bp.hero } : {}),
      ...(Array.isArray(bp.layout) ? { layout: bp.layout } : {}),
    }

    if (existingId != null) {
      if (!overwriteExisting) {
        pagesSkipped++
        continue
      }
      await req.payload.update({
        collection: 'pages',
        id: existingId,
        data: baseData as never,
        overrideAccess: true,
        req,
      })
      pagesUpdated++
    } else {
      const created = (await req.payload.create({
        collection: 'pages',
        data: baseData as never,
        overrideAccess: true,
        req,
      })) as { id: string | number }
      idBySlug.set(bp.slug, created.id)
      pagesCreated++
    }
  }

  // Pass 2: wire parent-child DNN relationships by parentSlug
  for (const bp of blueprint.pages.slice(0, 100)) {
    if (!bp?.slug || !bp.parentSlug) continue
    const childId = idBySlug.get(bp.slug)
    const parentId = idBySlug.get(bp.parentSlug)
    if (childId != null && parentId != null && String(childId) !== String(parentId)) {
      await req.payload.update({
        collection: 'pages',
        id: childId,
        data: { parent: parentId } as never,
        overrideAccess: true,
        req,
      })
    }
  }

  // Pass 3: idempotently restore non-secret connectors (e.g. youtube_channel cron sync)
  let connectorsCreated = 0
  if (Array.isArray(blueprint.connectors) && blueprint.connectors.length > 0) {
    const existingConns = await req.payload
      .find({
        collection: 'connectors',
        where: { tenant: { equals: ctx.tenantId } },
        limit: 100,
        depth: 0,
        overrideAccess: true,
        req,
      })
      .catch(() => ({ docs: [] }))

    for (const conn of blueprint.connectors.slice(0, 20)) {
      if (conn.type !== 'youtube_channel') continue
      const channelId = String(conn.config?.channelId || '').trim()
      if (!channelId) continue
      const dup = (existingConns.docs || []).some(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (c: any) => c.type === 'youtube_channel' && String(c?.config?.channelId || '').trim() === channelId,
      )
      if (dup) continue
      await req.payload.create({
        collection: 'connectors',
        data: {
          tenant: tenantVal,
          name: String(conn.name || 'YouTube Channel Sync').slice(0, 120),
          type: 'youtube_channel',
          enabled: conn.enabled !== false,
          status: 'active',
          config: sanitizeConnectorConfig(conn.config),
        } as never,
        overrideAccess: true,
        req,
      })
      connectorsCreated++
    }
  }

  return Response.json({
    ok: true,
    pagesCreated,
    pagesUpdated,
    pagesSkipped,
    connectorsCreated,
  })
}
