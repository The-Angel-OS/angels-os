/**
 * Circle & Angel OS Member Directory Endpoints — /api/circle-ops/*
 *
 *   - GET  /api/circle-ops/directory?q=<name>  (privacy-safe search of Angel OS users;
 *                                               NEVER exposes peer email addresses)
 *   - POST /api/circle-ops/add-member          (add an existing Angel OS user by userId
 *                                               into a Space + Tenant cleanly)
 *
 * Zero DB migrations. Strictly authenticated & rate-limited.
 */
import type { PayloadHandler } from 'payload'
import { ADMIN_ROLES, checkRole } from '@/access/utilities'
import { applyRateLimit } from '@/utilities/apiRateLimiter'
import { markBetaContactConverted } from '@/utilities/trackBetaConversion'

const MANAGER_ROLES = new Set(['tenant_admin', 'tenant_manager', 'space_admin', 'moderator'])

export const circleDirectoryHandler: PayloadHandler = async (req) => {
  const { payload, user } = req
  if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 })

  const denied = applyRateLimit(req, 'default')
  if (denied) return denied

  const url = new URL(req.url || '', 'http://localhost')
  const q = (url.searchParams.get('q') || '').trim()
  if (q.length < 2) {
    return Response.json({ ok: true, users: [] })
  }

  const res = await payload.find({
    collection: 'users',
    where: {
      and: [
        { name: { contains: q } },
        { id: { not_equals: user.id } },
      ],
    },
    limit: 15,
    depth: 0,
    sort: 'name',
    overrideAccess: true,
  })

  // Strict privacy redaction: NEVER return peer email addresses
  const users = (res.docs as unknown as Array<Record<string, unknown>>)
    .filter((u) => !u.isSystemUser)
    .map((u) => ({
      id: String(u.id),
      name: String(u.name || 'Angel OS Member'),
    }))

  return Response.json({ ok: true, users })
}

export const circleAddMemberHandler: PayloadHandler = async (req) => {
  const { payload, user } = req
  if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 })

  const denied = applyRateLimit(req, 'default')
  if (denied) return denied

  let body: Record<string, unknown> = {}
  try {
    body = (await (req as Request).json()) as Record<string, unknown>
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const spaceId = body.spaceId as string | number | undefined
  const targetUserId = body.userId as string | number | undefined
  const role =
    body.role === 'moderator' || body.role === 'space_admin' || body.role === 'guest'
      ? body.role
      : 'member'

  if (!spaceId || !targetUserId) {
    return Response.json({ error: 'spaceId and userId are required' }, { status: 400 })
  }

  // Load Space & verify caller has manager standing
  const space = (await payload
    .findByID({ collection: 'spaces', id: Number(spaceId), depth: 0, overrideAccess: true })
    .catch(() => null)) as { id: number | string; tenant?: number | { id: number } } | null

  if (!space) {
    return Response.json({ error: 'Space not found' }, { status: 404 })
  }
  const tenantId =
    space.tenant && typeof space.tenant === 'object' ? space.tenant.id : Number(space.tenant || 1)

  let canManage = checkRole(ADMIN_ROLES, user)
  if (!canManage) {
    const [spMem, tMem] = await Promise.all([
      payload.find({
        collection: 'space-memberships',
        where: {
          and: [
            { user: { equals: user.id } },
            { space: { equals: Number(spaceId) } },
            { status: { equals: 'active' } },
          ],
        },
        limit: 5,
        depth: 0,
        overrideAccess: true,
      }),
      payload.find({
        collection: 'tenant-memberships',
        where: {
          and: [
            { user: { equals: user.id } },
            { tenant: { equals: tenantId } },
            { status: { equals: 'active' } },
          ],
        },
        limit: 5,
        depth: 0,
        overrideAccess: true,
      }),
    ])
    canManage =
      spMem.docs.some((m) => MANAGER_ROLES.has(String((m as { role?: string }).role))) ||
      tMem.docs.some((m) => MANAGER_ROLES.has(String((m as { role?: string }).role)))
  }

  if (!canManage) {
    return Response.json({ error: 'Not permitted to add members to this circle' }, { status: 403 })
  }

  // Verify target user exists
  const targetUser = (await payload
    .findByID({ collection: 'users', id: Number(targetUserId), depth: 0, overrideAccess: true })
    .catch(() => null)) as { id: number | string; name?: string; email?: string } | null

  if (!targetUser) {
    return Response.json({ error: 'Target user not found' }, { status: 404 })
  }

  // Ensure TenantMembership exists
  const existingTM = await payload.find({
    collection: 'tenant-memberships',
    where: {
      and: [
        { user: { equals: targetUser.id } },
        { tenant: { equals: tenantId } },
      ],
    },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  if (existingTM.docs.length === 0) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (payload.create as any)({
      collection: 'tenant-memberships',
      data: {
        user: targetUser.id,
        tenant: tenantId,
        role: 'tenant_member',
        status: 'active',
        joinedAt: new Date().toISOString(),
      },
      overrideAccess: true,
    })
  }

  // Ensure SpaceMembership exists (or activate if pending)
  const existingSM = await payload.find({
    collection: 'space-memberships',
    where: {
      and: [
        { user: { equals: targetUser.id } },
        { space: { equals: Number(spaceId) } },
      ],
    },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  if (existingSM.docs[0]) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (payload.update as any)({
      collection: 'space-memberships',
      id: existingSM.docs[0].id,
      data: { status: 'active', role },
      overrideAccess: true,
    })
  } else {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (payload.create as any)({
      collection: 'space-memberships',
      data: {
        user: targetUser.id,
        space: Number(spaceId),
        tenant: tenantId,
        role,
        status: 'active',
        joinedAt: new Date().toISOString(),
      },
      overrideAccess: true,
    })
  }

  // Auto-mark beta conversion if they were in our 498-dev drip list
  if (targetUser.email) {
    void markBetaContactConverted(payload, targetUser.email)
  }

  return Response.json({
    ok: true,
    added: {
      id: String(targetUser.id),
      name: String(targetUser.name || 'Member'),
      role,
    },
  })
}
