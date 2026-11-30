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
