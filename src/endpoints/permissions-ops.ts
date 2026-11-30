import type { PayloadHandler, PayloadRequest } from 'payload'

import { canManagePortal } from '@/utilities/canManagePortal'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { ROLE_ALL_USERS, ROLE_REGISTERED } from '@/services/PermissionService'

/**
 * Oqtane Management Suite #21.5 — Visual Role × Permission Matrix API
 *
 *   GET  /api/permissions-ops/matrix?entityName=page|space|applet
 *   POST /api/permissions-ops/set
 *
 * Surfaces the already-shipped Oqtane Spine 2 `permissions` collection
 * (`PermissionService`) as a clean 3-state Role × Permission matrix:
 *   - 'inherit' (no explicit row; falls back to platform/tenant/space role defaults)
 *   - 'allow'   (explicit `isAuthorized: true` grant)
 *   - 'deny'    (explicit `isAuthorized: false` deny — deny wins!)
 *
 * Security invariants:
 *   - Requires authenticated `canManagePortal(payload, user, tenantId)`.
 *   - Tenant is resolved from host headers; page/space entity ownership is verified.
 */

export const MATRIX_ROLES = [
  { key: ROLE_ALL_USERS, label: 'All Users (Public)' },
  { key: ROLE_REGISTERED, label: 'Signed-In Users' },
  { key: 'tenant_member', label: 'Members' },
  { key: 'space_moderator', label: 'Moderators' },
  { key: 'tenant_manager', label: 'Managers' },
  { key: 'tenant_admin', label: 'Portal Admins' },
] as const

export const MATRIX_PERMISSIONS = ['View', 'Edit', 'Manage'] as const
export const VALID_ENTITY_NAMES = new Set(['page', 'space', 'applet'])
export const VALID_PERMISSIONS = new Set<string>(MATRIX_PERMISSIONS)
export const VALID_ROLES = new Set<string>(MATRIX_ROLES.map((r) => r.key))

export const BUILTIN_APPLETS = [
  { id: 'task-board', label: 'Task Board (Kanban)', slug: 'task-board' },
  { id: 'notes-tree', label: 'Notes Tree', slug: 'notes-tree' },
  { id: 'book-viewer', label: 'Book Viewer', slug: 'book-viewer' },
  { id: 'livekit-room', label: 'LiveKit Voice & Video', slug: 'livekit-room' },
  { id: 'kdp-studio', label: 'KDP Book Studio', slug: 'kdp-studio' },
] as const

export type MatrixCellState = 'inherit' | 'allow' | 'deny'

/**
 * Pure effective-default matrix resolver — reflects Angel OS's real baseline
 * access rules (page `access`, space `visibility`, applet standing) when no
 * explicit `permissions` override row exists yet.
 */
export function computeDefaultAllows(
  entityName: string,
  entityMeta: { id: string; access?: string | null; visibility?: string | null },
  roleKey: string,
  permissionName: string,
): boolean {
  const isManager = roleKey === 'tenant_admin' || roleKey === 'tenant_manager'
  const isMod = isManager || roleKey === 'space_moderator'
  const isMember = isMod || roleKey === 'tenant_member'
  const isSignedIn = isMember || roleKey === ROLE_REGISTERED

  if (permissionName === 'Manage') return isManager
  if (permissionName === 'Edit') {
    if (entityName === 'page') return isManager
    if (entityName === 'applet' && entityMeta.id === 'kdp-studio') return isManager
    return isMod
  }

  // permissionName === 'View'
  if (entityName === 'page') {
    const acc = entityMeta.access || 'public'
    if (acc === 'public') return true
    if (acc === 'authenticated') return isSignedIn
    return isMember // 'members' | 'good_standing'
  }
  if (entityName === 'space') {
    const vis = entityMeta.visibility || 'invite_only'
    if (vis === 'public') return true
    return isMember
  }
  if (entityName === 'applet') {
    if (entityMeta.id === 'kdp-studio') return isManager
    return isMember
  }
  return false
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

export const permissionsMatrixGetHandler: PayloadHandler = async (req: PayloadRequest) => {
  const ctx = await requireManagerAndTenant(req)
  if (ctx instanceof Response) return ctx

  const url = new URL(req.url || '', 'http://localhost')
  const rawEntity = url.searchParams.get('entityName') || 'page'
  const entityName = VALID_ENTITY_NAMES.has(rawEntity) ? rawEntity : 'page'

  let entities: Array<{
    id: string
    label: string
    subtitle?: string
    access?: string | null
    visibility?: string | null
  }> = []

  if (entityName === 'page') {
    const pagesRes = await req.payload.find({
      collection: 'pages',
      where: { tenant: { equals: ctx.tenantId } },
      limit: 200,
      depth: 0,
      sort: 'title',
      overrideAccess: true,
      req,
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    entities = (pagesRes.docs || []).map((p: any) => ({
      id: String(p.id),
      label: String(p.title || p.slug || `Page #${p.id}`),
      subtitle: p.slug ? `/${p.slug} · ${p.access || 'public'}` : undefined,
      access: p.access || 'public',
    }))
  } else if (entityName === 'space') {
    const spacesRes = await req.payload.find({
      collection: 'spaces',
      where: { tenant: { equals: ctx.tenantId } },
      limit: 100,
      depth: 0,
      sort: 'name',
      overrideAccess: true,
      req,
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    entities = (spacesRes.docs || []).map((s: any) => ({
      id: String(s.id),
      label: String(s.name || s.slug || `Space #${s.id}`),
      subtitle: s.slug ? `#${s.slug} · ${s.visibility || 'invite_only'}` : undefined,
      visibility: s.visibility || 'invite_only',
    }))
  } else {
    entities = BUILTIN_APPLETS.map((a) => ({
      id: a.id,
      label: a.label,
      subtitle: `applet:${a.slug}`,
    }))
  }

  const rowsRes = await req.payload
    .find({
      collection: 'permissions',
      where: {
        and: [
          { tenant: { equals: ctx.tenantId } },
          { entityName: { equals: entityName } },
        ],
      },
      limit: 1000,
      depth: 0,
      overrideAccess: true,
      req,
    })
    .catch(() => ({ docs: [] }))

  // Map key `${entityId}::${roleName}::${permissionName}` -> 'allow' | 'deny'
  const cells: Record<string, MatrixCellState> = {}
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const row of (rowsRes.docs || []) as any[]) {
    if (!row.roleName || !row.permissionName || !row.entityId) continue
    const key = `${String(row.entityId)}::${String(row.roleName)}::${String(row.permissionName)}`
    cells[key] = row.isAuthorized === false ? 'deny' : 'allow'
  }

  // Compute effective defaults for every (entity, role, permission) cell
  const defaults: Record<string, boolean> = {}
  for (const ent of entities) {
    for (const role of MATRIX_ROLES) {
      for (const perm of MATRIX_PERMISSIONS) {
        const key = `${ent.id}::${role.key}::${perm}`
        defaults[key] = computeDefaultAllows(entityName, ent, role.key, perm)
      }
    }
  }

  return Response.json({
    ok: true,
    entityName,
    roles: MATRIX_ROLES,
    permissions: MATRIX_PERMISSIONS,
    entities,
    cells,
    defaults,
  })
}

export const permissionsMatrixSetHandler: PayloadHandler = async (req: PayloadRequest) => {
  const ctx = await requireManagerAndTenant(req)
  if (ctx instanceof Response) return ctx

  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON request body.' }, { status: 400 })
  }

  const entityName = String(body.entityName || '').trim()
  const entityId = String(body.entityId || '').trim()
  const roleName = String(body.roleName || '').trim()
  const permissionName = String(body.permissionName || '').trim()
  const state = String(body.state || '').trim() as MatrixCellState

  if (!VALID_ENTITY_NAMES.has(entityName)) {
    return Response.json({ message: `Invalid entityName: ${entityName}` }, { status: 400 })
  }
  if (!entityId) {
    return Response.json({ message: '`entityId` is required.' }, { status: 400 })
  }
  if (!VALID_ROLES.has(roleName)) {
    return Response.json({ message: `Invalid roleName: ${roleName}` }, { status: 400 })
  }
  if (!VALID_PERMISSIONS.has(permissionName)) {
    return Response.json({ message: `Invalid permissionName: ${permissionName}` }, { status: 400 })
  }
  if (state !== 'inherit' && state !== 'allow' && state !== 'deny') {
    return Response.json({ message: '`state` must be inherit, allow, or deny.' }, { status: 400 })
  }

  // Verify entity belongs to this tenant for page / space
  if (entityName === 'page' || entityName === 'space') {
    const col = entityName === 'page' ? 'pages' : 'spaces'
    const owned = await req.payload.find({
      collection: col,
      where: {
        and: [
          { id: { equals: /^\d+$/.test(entityId) ? Number(entityId) : entityId } },
          { tenant: { equals: ctx.tenantId } },
        ],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
      req,
    })
    if ((owned.docs || []).length === 0) {
      return Response.json(
        { message: `${entityName} ${entityId} not found in this portal.` },
        { status: 404 },
      )
    }
  }

  const existing = await req.payload.find({
    collection: 'permissions',
    where: {
      and: [
        { tenant: { equals: ctx.tenantId } },
        { entityName: { equals: entityName } },
        { entityId: { equals: entityId } },
        { roleName: { equals: roleName } },
        { permissionName: { equals: permissionName } },
      ],
    },
    limit: 10,
    depth: 0,
    overrideAccess: true,
    req,
  })

  if (state === 'inherit') {
    for (const doc of existing.docs as Array<{ id: string | number }>) {
      await req.payload.delete({
        collection: 'permissions',
        id: doc.id,
        overrideAccess: true,
        req,
      })
    }
    return Response.json({ ok: true, state: 'inherit' })
  }

  const isAuthorized = state === 'allow'
  const first = existing.docs?.[0] as { id: string | number } | undefined
  if (first) {
    await req.payload.update({
      collection: 'permissions',
      id: first.id,
      data: { isAuthorized },
      overrideAccess: true,
      req,
    })
  } else {
    await req.payload.create({
      collection: 'permissions',
      data: {
        tenant: typeof ctx.tenantId === 'string' && /^\d+$/.test(ctx.tenantId) ? Number(ctx.tenantId) : ctx.tenantId,
        entityName,
        entityId,
        roleName,
        permissionName,
        isAuthorized,
      } as never,
      overrideAccess: true,
      req,
    })
  }

  return Response.json({ ok: true, state })
}
