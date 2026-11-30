import type { PayloadHandler, PayloadRequest } from 'payload'

import { canManagePortal } from '@/utilities/canManagePortal'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'

/**
 * Oqtane Management Suite #21.6 — Official @payloadcms/plugin-redirects Manager API
 *
 *   GET  /api/redirects-ops/list   — list tenant-scoped 301/302 redirect rules
 *   POST /api/redirects-ops/create — create a validated 301/302 redirect rule
 *   POST /api/redirects-ops/delete — delete a tenant-owned redirect rule
 *
 * Security invariants:
 *   1. Authenticated portal manager (`canManagePortal`) required.
 *   2. Tenant is resolved server-side from host headers.
 *   3. `from` must be a safe leading-slash path (no protocol/scheme).
 *   4. `toUrl` must be either a relative `/path` or `http(s)://` URL (no `javascript:`/`data:`).
 */

export function normalizeRedirectFrom(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  if (withSlash.startsWith('//') || /\s/.test(withSlash)) return null
  return withSlash.length > 1 && withSlash.endsWith('/') ? withSlash.slice(0, -1) : withSlash
}

export function isValidRedirectTarget(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true
  try {
    const u = new URL(trimmed)
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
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

export const redirectsListHandler: PayloadHandler = async (req: PayloadRequest) => {
  const ctx = await requireManagerAndTenant(req)
  if (ctx instanceof Response) return ctx

  const res = await req.payload.find({
    collection: 'redirects' as never,
    where: { tenant: { equals: ctx.tenantId } } as never,
    limit: 500,
    depth: 1,
    sort: '-updatedAt',
    overrideAccess: true,
    req,
  })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const items = ((res.docs || []) as any[]).map((doc) => {
    let targetUrl = doc.to?.url || ''
    if (doc.to?.type === 'reference' && doc.to?.reference?.value) {
      const refDoc = doc.to.reference.value
      const refSlug = typeof refDoc === 'object' ? refDoc.slug : null
      const rel = doc.to.reference.relationTo
      if (refSlug) {
        targetUrl = rel === 'posts' ? `/posts/${refSlug}` : `/${refSlug}`
      }
    }
    return {
      id: doc.id,
      from: String(doc.from || ''),
      toUrl: String(targetUrl),
      toType: String(doc.to?.type || 'custom'),
      type: String(doc.type || '301'),
      updatedAt: String(doc.updatedAt || ''),
    }
  })

  return Response.json({ ok: true, items })
}

export const redirectsCreateHandler: PayloadHandler = async (req: PayloadRequest) => {
  const ctx = await requireManagerAndTenant(req)
  if (ctx instanceof Response) return ctx

  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON request body.' }, { status: 400 })
  }

  const from = normalizeRedirectFrom(String(body.from || ''))
  if (!from) {
    return Response.json({ message: 'Valid source path starting with `/` is required.' }, { status: 400 })
  }

  const toUrl = String(body.toUrl || '').trim()
  if (!isValidRedirectTarget(toUrl)) {
    return Response.json(
      { message: 'Destination must be a relative `/path` or an `http(s)://` URL.' },
      { status: 400 },
    )
  }

  if (from === toUrl) {
    return Response.json({ message: 'Source and destination cannot be identical.' }, { status: 400 })
  }

  const type = body.type === '302' ? '302' : '301'
  const tenantVal =
    typeof ctx.tenantId === 'string' && /^\d+$/.test(ctx.tenantId) ? Number(ctx.tenantId) : ctx.tenantId

  // Prevent duplicate `from` within the same tenant
  const dup = await req.payload.find({
    collection: 'redirects' as never,
    where: {
      and: [{ tenant: { equals: ctx.tenantId } }, { from: { equals: from } }],
    } as never,
    limit: 1,
    depth: 0,
    overrideAccess: true,
    req,
  })
  if ((dup.docs || []).length > 0) {
    return Response.json(
      { message: `A redirect for "${from}" already exists in this portal.` },
      { status: 409 },
    )
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const created = (await req.payload.create({
    collection: 'redirects' as never,
    data: {
      tenant: tenantVal,
      from,
      type,
      to: {
        type: 'custom',
        url: toUrl,
      },
    } as never,
    overrideAccess: true,
    req,
  })) as any

  return Response.json({
    ok: true,
    item: {
      id: created.id,
      from: String(created.from || from),
      toUrl,
      toType: 'custom',
      type,
      updatedAt: String(created.updatedAt || new Date().toISOString()),
    },
  })
}

export const redirectsDeleteHandler: PayloadHandler = async (req: PayloadRequest) => {
  const ctx = await requireManagerAndTenant(req)
  if (ctx instanceof Response) return ctx

  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON request body.' }, { status: 400 })
  }

  const rawId = body.id
  if (rawId === undefined || rawId === null || rawId === '') {
    return Response.json({ message: '`id` is required.' }, { status: 400 })
  }

  const existing = await req.payload.find({
    collection: 'redirects' as never,
    where: {
      and: [
        { id: { equals: typeof rawId === 'string' && /^\d+$/.test(rawId) ? Number(rawId) : rawId } },
        { tenant: { equals: ctx.tenantId } },
      ],
    } as never,
    limit: 1,
    depth: 0,
    overrideAccess: true,
    req,
  })

  if ((existing.docs || []).length === 0) {
    return Response.json({ message: 'Redirect not found in this portal.' }, { status: 404 })
  }

  await req.payload.delete({
    collection: 'redirects' as never,
    id: (existing.docs[0] as { id: string | number }).id,
    overrideAccess: true,
    req,
  })

  return Response.json({ ok: true })
}
