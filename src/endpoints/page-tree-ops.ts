import type { PayloadHandler, PayloadRequest } from 'payload'

import { canManagePortal } from '@/utilities/canManagePortal'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import {
  normalizeParentId,
  VALID_PAGE_ACCESS_LEVELS,
  wouldCreateCycle,
} from '@/utilities/pageTree'

/**
 * Oqtane Management Suite #21.1 — DNN / Oqtane Visual Page-Tree & Menu Editor API
 *
 *   POST /api/page-tree-ops/update
 *
 * Accepts either a single page patch:
 *   { id, parent?, navOrder?, showInNav?, navLabel?, access? }
 * or an atomic batch of patches (e.g. sibling drag-and-drop reorder):
 *   { updates: Array<{ id, parent?, navOrder?, showInNav?, navLabel?, access? }> }
 *
 * Security invariants:
 *   1. Requires an authenticated user who passes `canManagePortal(payload, user, tenantId)`.
 *   2. Tenant is resolved server-side from host headers — never trusted from body.
 *   3. Every target page AND every proposed `parent` page MUST belong to `tenantId`.
 *   4. Self-parenting and multi-hop cycles are rejected with HTTP 400 before any write.
 *   5. Only navigation/access fields (`parent`, `navOrder`, `showInNav`, `navLabel`, `access`)
 *      may be mutated by this endpoint.
 */

interface PageTreePatch {
  id: string | number
  parent?: string | number | null
  navOrder?: number | null
  showInNav?: boolean
  navLabel?: string | null
  access?: string
}

function coerceId(raw: unknown): number | string | null {
  if (raw === null || raw === undefined || raw === '') return null
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return null
    if (/^\d+$/.test(trimmed)) return Number(trimmed)
    return trimmed
  }
  return null
}

export const pageTreeUpdateHandler: PayloadHandler = async (req: PayloadRequest) => {
  const user = req.user
  if (!user?.id) {
    return Response.json({ message: 'Authentication required.' }, { status: 401 })
  }

  const { tenantId } = await resolveTenantFromHeaders()
  if (!tenantId) {
    return Response.json({ message: 'No portal context for this request.' }, { status: 400 })
  }

  const allowed = await canManagePortal(req.payload, user, tenantId)
  if (!allowed) {
    return Response.json({ message: 'Portal manager permission required.' }, { status: 403 })
  }

  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON request body.' }, { status: 400 })
  }

  const rawUpdates: PageTreePatch[] = Array.isArray(body.updates)
    ? (body.updates as PageTreePatch[])
    : body.id !== undefined
      ? [body as unknown as PageTreePatch]
      : []

  if (rawUpdates.length === 0) {
    return Response.json({ message: 'Provide `id` or a non-empty `updates` array.' }, { status: 400 })
  }

  if (rawUpdates.length > 100) {
    return Response.json({ message: 'Too many updates in a single batch (max 100).' }, { status: 400 })
  }

  // Load all pages for this tenant once so we can verify tenant ownership and cycle safety
  const tenantPagesRes = await req.payload.find({
    collection: 'pages',
    where: { tenant: { equals: tenantId } },
    limit: 500,
    depth: 0,
    overrideAccess: true,
    req,
  })

  const tenantPages = (tenantPagesRes.docs || []) as Array<{
    id: string | number
    parent?: unknown
    slug?: string
    title?: string
    navOrder?: number | null
    showInNav?: boolean | null
    navLabel?: string | null
    access?: string | null
  }>

  const byId = new Map<string, (typeof tenantPages)[number]>()
  for (const p of tenantPages) {
    byId.set(String(p.id), p)
  }

  // Simulate the batch on a virtual parent graph to catch cycles across multi-item moves
  const virtualGraph = tenantPages.map((p) => ({
    id: p.id,
    parent: normalizeParentId(p.parent),
  }))

  const prepared: Array<{ id: number | string; data: Record<string, unknown> }> = []

  for (const patch of rawUpdates) {
    const coercedId = coerceId(patch?.id)
    if (coercedId === null) {
      return Response.json({ message: 'Each update requires a valid page `id`.' }, { status: 400 })
    }

    const existing = byId.get(String(coercedId))
    if (!existing) {
      return Response.json(
        { message: `Page ${String(coercedId)} not found in this portal.` },
        { status: 404 },
      )
    }

    const data: Record<string, unknown> = {}

    if ('parent' in patch) {
      const nextParent = coerceId(patch.parent)
      if (nextParent !== null) {
        if (!byId.has(String(nextParent))) {
          return Response.json(
            { message: `Parent page ${String(nextParent)} not found in this portal.` },
            { status: 400 },
          )
        }
        if (wouldCreateCycle(virtualGraph, existing.id, nextParent)) {
          return Response.json(
            { message: 'Cannot nest a page under itself or one of its own descendants.' },
            { status: 400 },
          )
        }
      }
      data.parent = nextParent
      const vNode = virtualGraph.find((v) => String(v.id) === String(existing.id))
      if (vNode) vNode.parent = nextParent === null ? null : String(nextParent)
    }

    if ('navOrder' in patch) {
      if (patch.navOrder === null || patch.navOrder === undefined || (patch.navOrder as unknown) === '') {
        data.navOrder = null
      } else {
        const num = Number(patch.navOrder)
        if (!Number.isFinite(num)) {
          return Response.json({ message: 'Invalid `navOrder` value.' }, { status: 400 })
        }
        data.navOrder = Math.round(num)
      }
    }

    if ('showInNav' in patch) {
      if (typeof patch.showInNav !== 'boolean') {
        return Response.json({ message: '`showInNav` must be a boolean.' }, { status: 400 })
      }
      data.showInNav = patch.showInNav
    }

    if ('navLabel' in patch) {
      if (patch.navLabel === null || patch.navLabel === undefined) {
        data.navLabel = null
      } else {
        const trimmed = String(patch.navLabel).trim().slice(0, 80)
        data.navLabel = trimmed || null
      }
    }

    if ('access' in patch) {
      const nextAccess = String(patch.access || 'public')
      if (!VALID_PAGE_ACCESS_LEVELS.has(nextAccess)) {
        return Response.json({ message: `Invalid access level: ${nextAccess}` }, { status: 400 })
      }
      data.access = nextAccess
    }

    if (Object.keys(data).length > 0) {
      prepared.push({ id: existing.id, data })
    }
  }

  const updated: Array<{
    id: string | number
    parent: string | number | null
    navOrder: number | null
    showInNav: boolean
    navLabel: string | null
    access: string
  }> = []

  for (const item of prepared) {
    const doc = (await req.payload.update({
      collection: 'pages',
      id: item.id,
      data: item.data,
      depth: 0,
      overrideAccess: true,
      req,
    })) as {
      id: string | number
      parent?: unknown
      navOrder?: number | null
      showInNav?: boolean | null
      navLabel?: string | null
      access?: string | null
    }

    updated.push({
      id: doc.id,
      parent: normalizeParentId(doc.parent),
      navOrder: typeof doc.navOrder === 'number' ? doc.navOrder : null,
      showInNav: doc.showInNav !== false,
      navLabel: doc.navLabel ?? null,
      access: doc.access || 'public',
    })
  }

  return Response.json({
    ok: true,
    updatedCount: updated.length,
    updated,
  })
}

function slugifyTitle(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

function buildStarterLexical(heading: string, bodyText: string) {
  return {
    root: {
      type: 'root',
      format: '',
      indent: 0,
      version: 1,
      direction: 'ltr',
      children: [
        {
          type: 'heading',
          tag: 'h2',
          format: '',
          indent: 0,
          version: 1,
          direction: 'ltr',
          children: [{ type: 'text', text: heading, format: 0, detail: 0, mode: 'normal', style: '', version: 1 }],
        },
        {
          type: 'paragraph',
          format: '',
          indent: 0,
          version: 1,
          direction: 'ltr',
          children: [
            {
              type: 'text',
              text: bodyText || `Welcome to ${heading}. Edit this content in the page editor or ask LEO to expand it.`,
              format: 0,
              detail: 0,
              mode: 'normal',
              style: '',
              version: 1,
            },
          ],
        },
      ],
    },
  }
}

/**
 * POST /api/page-tree-ops/create
 *
 * Quick-create a Page or Post directly from the DNN/Oqtane Menu Editor.
 * Strictly requires `canManagePortal` and scopes to host-resolved `tenantId`.
 */
export const pageTreeCreateHandler: PayloadHandler = async (req: PayloadRequest) => {
  const user = req.user
  if (!user?.id) {
    return Response.json({ message: 'Authentication required.' }, { status: 401 })
  }

  const { tenantId } = await resolveTenantFromHeaders()
  if (!tenantId) {
    return Response.json({ message: 'No portal context for this request.' }, { status: 400 })
  }

  const allowed = await canManagePortal(req.payload, user, tenantId)
  if (!allowed) {
    return Response.json({ message: 'Portal manager permission required.' }, { status: 403 })
  }

  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON request body.' }, { status: 400 })
  }

  const kind = body.kind === 'post' ? 'post' : 'page'
  const title = String(body.title || '').trim().slice(0, 140)
  if (!title) {
    return Response.json({ message: 'Title is required.' }, { status: 400 })
  }

  const requestedSlug = String(body.slug || '').trim()
  let slug = slugifyTitle(requestedSlug || title)
  if (!slug) slug = `${kind}-${Date.now().toString(36)}`

  const status = body.status === 'draft' ? 'draft' : 'published'
  const summary = String(body.summary || '').trim().slice(0, 600)

  // Ensure slug uniqueness within this tenant
  const dup = await req.payload.find({
    collection: kind === 'post' ? 'posts' : 'pages',
    where: { and: [{ tenant: { equals: tenantId } }, { slug: { equals: slug } }] },
    limit: 1,
    depth: 0,
    overrideAccess: true,
    req,
  })
  if ((dup.docs || []).length > 0) {
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`
  }

  if (kind === 'post') {
    const created = (await req.payload.create({
      collection: 'posts',
      data: {
        tenant: tenantId,
        title,
        slug,
        _status: status,
        publishedOn: new Date().toISOString(),
        authors: [user.id],
        content: buildStarterLexical(title, summary),
        ...(summary ? { meta: { description: summary.slice(0, 160) } } : {}),
      } as never,
      depth: 0,
      overrideAccess: true,
      req,
    })) as { id: string | number; title?: string; slug?: string; _status?: string; updatedAt?: string }

    return Response.json({
      ok: true,
      kind: 'post',
      doc: {
        id: created.id,
        title: created.title || title,
        slug: created.slug || slug,
        url: `/posts/${created.slug || slug}`,
        _status: created._status || status,
        updatedAt: created.updatedAt || new Date().toISOString(),
      },
    })
  }

  // kind === 'page'
  const parentId = coerceId(body.parent)
  if (parentId !== null) {
    const parentCheck = await req.payload.find({
      collection: 'pages',
      where: { and: [{ id: { equals: parentId } }, { tenant: { equals: tenantId } }] },
      limit: 1,
      depth: 0,
      overrideAccess: true,
      req,
    })
    if ((parentCheck.docs || []).length === 0) {
      return Response.json({ message: 'Selected parent page not found in this portal.' }, { status: 400 })
    }
  }

  const access = String(body.access || 'public')
  if (!VALID_PAGE_ACCESS_LEVELS.has(access)) {
    return Response.json({ message: `Invalid access level: ${access}` }, { status: 400 })
  }

  const showInNav = body.showInNav !== false
  const navLabel = typeof body.navLabel === 'string' && body.navLabel.trim() ? body.navLabel.trim().slice(0, 80) : null
  const navOrder =
    typeof body.navOrder === 'number' && Number.isFinite(body.navOrder) ? Math.round(body.navOrder) : 50

  const created = (await req.payload.create({
    collection: 'pages',
    data: {
      tenant: tenantId,
      title,
      slug,
      _status: status,
      showInNav,
      navLabel,
      navOrder,
      access,
      ...(parentId !== null ? { parent: parentId } : {}),
      hero: { type: 'lowImpact', richText: buildStarterLexical(title, summary) },
      layout: [
        {
          blockType: 'content',
          columns: [
            {
              size: 'full',
              richText: buildStarterLexical(title, summary),
            },
          ],
        },
      ],
    } as never,
    depth: 0,
    overrideAccess: true,
    req,
  })) as {
    id: string | number
    title?: string
    slug?: string
    _status?: string
    showInNav?: boolean | null
    navLabel?: string | null
    navOrder?: number | null
    access?: string | null
    parent?: unknown
    updatedAt?: string
  }

  return Response.json({
    ok: true,
    kind: 'page',
    doc: {
      id: created.id,
      title: created.title || title,
      slug: created.slug || slug,
      _status: created._status || status,
      showInNav: created.showInNav !== false,
      navLabel: created.navLabel ?? null,
      navOrder: typeof created.navOrder === 'number' ? created.navOrder : navOrder,
      access: created.access || access,
      parent: normalizeParentId(created.parent),
      updatedAt: created.updatedAt || new Date().toISOString(),
    },
  })
}
