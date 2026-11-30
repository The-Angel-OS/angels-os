/**
 * Oqtane Management Suite #21.4 — Recycle Bin (Dr. Beverly Crusher's "Healing Wand").
 *
 * Zero-migration soft-delete archive & 1-click restore backed by SettingService
 * (Oqtane Spine 3). Captures snapshots of deleted Pages, Posts, Products, and
 * Spaces before Postgres deletes the row, scoped strictly per tenant.
 */

import type { CollectionBeforeDeleteHook, Payload } from 'payload'
import { deleteSetting, getSetting, setSetting } from '@/services/SettingService'

export type RecycleCollection = 'pages' | 'posts' | 'products' | 'spaces'

export const RECYCLE_COLLECTIONS: readonly RecycleCollection[] = [
  'pages',
  'posts',
  'products',
  'spaces',
] as const

export const VALID_RECYCLE_COLLECTIONS: ReadonlySet<string> = new Set(RECYCLE_COLLECTIONS)

export const RECYCLE_ENTITY_NAME = 'RecycleBin'

export interface RecycleBinEntry {
  trashId: string
  collection: RecycleCollection
  originalId: string | number
  title: string
  slug: string | null
  deletedAt: string
  deletedBy: string | null
  tenantId: string | number
  doc: Record<string, unknown>
}

export interface RecycleBinSummary {
  trashId: string
  collection: RecycleCollection
  originalId: string | number
  title: string
  slug: string | null
  deletedAt: string
  deletedBy: string | null
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyPayload = Pick<Payload, 'find' | 'findByID' | 'create' | 'update' | 'delete'> | any

const STRIP_ON_RESTORE = new Set([
  'id',
  'createdAt',
  'updatedAt',
  '_v',
  '__v',
  'sizes',
])

export function extractTenantId(rawTenant: unknown): string | number | null {
  if (rawTenant === null || rawTenant === undefined || rawTenant === '') return null
  if (typeof rawTenant === 'object' && rawTenant !== null && 'id' in rawTenant) {
    const id = (rawTenant as { id?: unknown }).id
    return typeof id === 'number' || typeof id === 'string' ? id : null
  }
  return typeof rawTenant === 'number' || typeof rawTenant === 'string' ? rawTenant : null
}

/**
 * Strip system fields and pin `tenant` to the verified tenantId so restoring a
 * snapshot can never overwrite another doc's ID or leak across tenants.
 */
export function sanitizeDocForRestore(
  doc: Record<string, unknown>,
  tenantId: string | number,
  opts: { slugSuffix?: string } = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(doc)) {
    if (STRIP_ON_RESTORE.has(k)) continue
    if (v === undefined) continue
    out[k] = v
  }
  out.tenant = typeof tenantId === 'string' && /^\d+$/.test(tenantId) ? Number(tenantId) : tenantId
  if (opts.slugSuffix && typeof out.slug === 'string' && out.slug.trim()) {
    out.slug = `${out.slug.trim()}-${opts.slugSuffix}`
  }
  return out
}

export function buildRecycleBinEntry(
  collection: RecycleCollection,
  doc: Record<string, unknown>,
  tenantId: string | number,
  deletedBy?: string | null,
): RecycleBinEntry {
  const originalId = (doc.id as string | number) ?? 'unknown'
  const stamp = Date.now().toString(36)
  const trashId = `${collection}:${String(originalId)}:${stamp}`
  const title =
    (typeof doc.title === 'string' && doc.title.trim()) ||
    (typeof doc.name === 'string' && doc.name.trim()) ||
    (typeof doc.slug === 'string' && doc.slug.trim()) ||
    `${collection} #${String(originalId)}`
  const slug = typeof doc.slug === 'string' && doc.slug.trim() ? doc.slug.trim() : null

  return {
    trashId,
    collection,
    originalId,
    title,
    slug,
    deletedAt: new Date().toISOString(),
    deletedBy: deletedBy ?? null,
    tenantId,
    doc,
  }
}

export function toRecycleBinSummary(entry: RecycleBinEntry): RecycleBinSummary {
  return {
    trashId: entry.trashId,
    collection: entry.collection,
    originalId: entry.originalId,
    title: entry.title,
    slug: entry.slug,
    deletedAt: entry.deletedAt,
    deletedBy: entry.deletedBy,
  }
}

export async function archiveToRecycleBin(
  payload: AnyPayload,
  entry: RecycleBinEntry,
): Promise<void> {
  await setSetting(
    payload,
    {
      entityName: RECYCLE_ENTITY_NAME,
      entityId: entry.trashId,
      tenantId: entry.tenantId,
    },
    'snapshot',
    JSON.stringify(entry),
    { isPrivate: true },
  )
}

export async function listRecycleBinEntries(
  payload: AnyPayload,
  tenantId: string | number,
  collectionFilter?: RecycleCollection | 'all',
): Promise<RecycleBinSummary[]> {
  const res = await payload.find({
    collection: 'settings',
    where: {
      and: [
        { entityName: { equals: RECYCLE_ENTITY_NAME } },
        { tenant: { equals: tenantId } },
        { settingName: { equals: 'snapshot' } },
      ],
    },
    limit: 250,
    depth: 0,
    sort: '-updatedAt',
    overrideAccess: true,
  })

  const out: RecycleBinSummary[] = []
  for (const row of (res.docs || []) as Array<{ settingValue?: string | null }>) {
    if (!row.settingValue) continue
    try {
      const parsed = JSON.parse(row.settingValue) as RecycleBinEntry
      if (!parsed?.trashId || !VALID_RECYCLE_COLLECTIONS.has(parsed.collection)) continue
      if (collectionFilter && collectionFilter !== 'all' && parsed.collection !== collectionFilter) {
        continue
      }
      out.push(toRecycleBinSummary(parsed))
    } catch {
      /* skip malformed snapshot */
    }
  }
  return out.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
}

export async function getRecycleBinEntry(
  payload: AnyPayload,
  tenantId: string | number,
  trashId: string,
): Promise<RecycleBinEntry | null> {
  const raw = await getSetting(
    payload,
    {
      entityName: RECYCLE_ENTITY_NAME,
      entityId: trashId,
      tenantId,
    },
    'snapshot',
  )
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as RecycleBinEntry
    if (!parsed?.trashId || !VALID_RECYCLE_COLLECTIONS.has(parsed.collection)) return null
    return parsed
  } catch {
    return null
  }
}

export async function deleteRecycleBinEntry(
  payload: AnyPayload,
  tenantId: string | number,
  trashId: string,
): Promise<void> {
  await deleteSetting(
    payload,
    {
      entityName: RECYCLE_ENTITY_NAME,
      entityId: trashId,
      tenantId,
    },
    'snapshot',
  )
}

/**
 * Reusable Payload `beforeDelete` hook that snapshots the document into the
 * tenant's Recycle Bin before deletion. Wrapped in try/catch so it can never
 * block a legitimate delete.
 */
export function createRecycleBinBeforeDeleteHook(
  collection: RecycleCollection,
): CollectionBeforeDeleteHook {
  return async ({ id, req }) => {
    if (req.context?.skipRecycleBin) return
    try {
      const existing = (await req.payload.findByID({
        collection,
        id,
        depth: 0,
        overrideAccess: true,
        req,
      })) as unknown as Record<string, unknown> | null

      if (!existing) return
      const tenantId = extractTenantId(existing.tenant)
      if (tenantId == null) return

      const deletedBy =
        (req.user as { email?: string; name?: string } | null)?.email ||
        (req.user as { name?: string } | null)?.name ||
        null

      const entry = buildRecycleBinEntry(collection, existing, tenantId, deletedBy)
      await archiveToRecycleBin(req.payload, entry)
    } catch (err) {
      req.payload.logger?.warn?.(
        `[recycleBin] Failed to archive ${collection}/${String(id)}: ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }
}
