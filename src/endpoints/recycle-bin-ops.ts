import type { PayloadHandler, PayloadRequest } from 'payload'

import { canManagePortal } from '@/utilities/canManagePortal'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import {
  deleteRecycleBinEntry,
  getRecycleBinEntry,
  listRecycleBinEntries,
  sanitizeDocForRestore,
  VALID_RECYCLE_COLLECTIONS,
  type RecycleCollection,
} from '@/utilities/recycleBin'

/**
 * Oqtane Management Suite #21.4 — Recycle Bin (Dr. Crusher's "Healing Wand") API
 *
 *   GET  /api/recycle-bin-ops/list    — list trashed items for the current portal
 *   POST /api/recycle-bin-ops/restore — point the healing wand & recreate the deleted doc
 *   POST /api/recycle-bin-ops/purge   — permanently purge one item or empty the bin
 *
 * Security invariants:
 *   1. Authenticated portal manager (`canManagePortal`) required.
 *   2. Tenant is resolved from host headers; snapshots are strictly tenant-scoped.
 *   3. Restored docs have `tenant` forcibly pinned to `tenantId` and system IDs stripped.
 */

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

export const recycleBinListHandler: PayloadHandler = async (req: PayloadRequest) => {
  const ctx = await requireManagerAndTenant(req)
  if (ctx instanceof Response) return ctx

  const url = new URL(req.url || '', 'http://localhost')
  const rawCol = url.searchParams.get('collection') || 'all'
  const filter: RecycleCollection | 'all' =
    rawCol === 'all' || VALID_RECYCLE_COLLECTIONS.has(rawCol)
      ? (rawCol as RecycleCollection | 'all')
      : 'all'

  const items = await listRecycleBinEntries(req.payload, ctx.tenantId, filter)
  return Response.json({ ok: true, items })
}

export const recycleBinRestoreHandler: PayloadHandler = async (req: PayloadRequest) => {
  const ctx = await requireManagerAndTenant(req)
  if (ctx instanceof Response) return ctx

  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON request body.' }, { status: 400 })
  }

  const trashId = String(body.trashId || '').trim()
  if (!trashId) {
    return Response.json({ message: '`trashId` is required.' }, { status: 400 })
  }

  const entry = await getRecycleBinEntry(req.payload, ctx.tenantId, trashId)
  if (!entry) {
    return Response.json({ message: 'Item not found in this portal recycle bin.' }, { status: 404 })
  }

  // Check for slug collision on collections that have slugs
  let slugSuffix: string | undefined
  if (entry.slug) {
    try {
      const collision = await req.payload.find({
        collection: entry.collection,
        where: {
          and: [
            { tenant: { equals: ctx.tenantId } },
            { slug: { equals: entry.slug } },
          ],
        },
        limit: 1,
        depth: 0,
        overrideAccess: true,
        req,
      })
      if ((collision.docs || []).length > 0) {
        slugSuffix = `restored-${Date.now().toString(36).slice(-4)}`
      }
    } catch {
      /* ignore collision pre-check errors */
    }
  }

  const restoreData = sanitizeDocForRestore(entry.doc, ctx.tenantId, { slugSuffix })

  try {
    const created = (await req.payload.create({
      collection: entry.collection,
      data: restoreData as never,
      overrideAccess: true,
      req,
    })) as { id: string | number; slug?: string; title?: string; name?: string }

    await deleteRecycleBinEntry(req.payload, ctx.tenantId, trashId)

    return Response.json({
      ok: true,
      restoredId: created.id,
      collection: entry.collection,
      slug: created.slug ?? entry.slug,
      title: created.title || created.name || entry.title,
      adminUrl: `/admin/collections/${entry.collection}/${created.id}`,
    })
  } catch (err) {
    return Response.json(
      {
        message: `Restore failed: ${err instanceof Error ? err.message : String(err)}`,
      },
      { status: 500 },
    )
  }
}

export const recycleBinPurgeHandler: PayloadHandler = async (req: PayloadRequest) => {
  const ctx = await requireManagerAndTenant(req)
  if (ctx instanceof Response) return ctx

  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON request body.' }, { status: 400 })
  }

  if (body.purgeAll === true) {
    const all = await listRecycleBinEntries(req.payload, ctx.tenantId, 'all')
    for (const item of all) {
      await deleteRecycleBinEntry(req.payload, ctx.tenantId, item.trashId)
    }
    return Response.json({ ok: true, purgedCount: all.length })
  }

  const trashId = String(body.trashId || '').trim()
  if (!trashId) {
    return Response.json({ message: 'Provide `trashId` or `purgeAll: true`.' }, { status: 400 })
  }

  const existing = await getRecycleBinEntry(req.payload, ctx.tenantId, trashId)
  if (!existing) {
    return Response.json({ message: 'Item not found in this portal recycle bin.' }, { status: 404 })
  }

  await deleteRecycleBinEntry(req.payload, ctx.tenantId, trashId)
  return Response.json({ ok: true, purgedCount: 1 })
}
