/**
 * PermissionService — the ONE way to ask "can this user do X to this entity?".
 *
 * Mirrors Oqtane's `IPermissionService` / `UserSecurity.IsAuthorized`, plus the
 * Angel OS trust composition Oqtane lacks. The resolver is a PURE, DETERMINISTIC
 * function of a resolved grant context — never an LLM, never in doubt, no per-check
 * surprise. (Security + cost: an LLM must never be the authorization oracle.)
 *
 * Two layers, by design:
 *   1. isAuthorized(ctx, permissionName, rows)  — PURE. No DB, no IO. Fully tested.
 *   2. resolveGrantContext / can               — fetch the context + rows, then 1.
 *
 * NON-BREAKING ADOPTION: with zero Permission rows, the resolver reproduces today's
 * behavior by deriving grants from platform roles + tenant membership.permissions[]
 * + space role. Explicit `permissions` rows are an ADDITIVE override/refine layer.
 *
 * @see docs/architecture/OQTANE_SPINE.md  (Spine 2 — Permissions)
 */
import { ADMIN_ROLES, checkRole } from '@/access/utilities'

// ── Vocabulary ──────────────────────────────────────────────────────────────
/** Special pseudo-roles every grant set may include (Oqtane convention). */
export const ROLE_ALL_USERS = 'All Users' // everyone, incl. anonymous
export const ROLE_REGISTERED = 'Registered Users' // any authenticated user

export interface PermissionRow {
  permissionName: string
  roleName?: string | null
  /** May be a populated user object or a raw id. */
  user?: { id: string | number } | string | number | null
  isAuthorized?: boolean | null
}

/**
 * The user's resolved grants in a given context — assemble ONCE (into SiteState),
 * then every can() check is in-memory. This is the unit the pure resolver consumes.
 */
export interface GrantContext {
  userId: string | number | null
  /** Every role-name the user holds here: platform + tenant + space + specials. */
  roles: string[]
  /** Platform-level super/admin/archangel → unconditional allow. */
  isPlatformAdmin: boolean
  /**
   * The tenant membership's permissions[] (e.g. 'manage_users') — the legacy
   * grant surface, mapped to permissionNames via TENANT_PERMISSION_MAP so the
   * resolver stays backward-compatible before explicit rows are seeded.
   */
  tenantPermissions: string[]
}

const idEq = (a: unknown, b: unknown) => a != null && b != null && String(a) === String(b)

const rowUserId = (row: PermissionRow): string | number | null => {
  const u = row.user
  if (u == null) return null
  return typeof u === 'object' ? (u as { id: string | number }).id : u
}

/**
 * Map a high-level permissionName to the legacy tenant-membership permission keys
 * that should also satisfy it. Keeps `can('Manage', ...)` working off the existing
 * `permissions: ['manage_users', ...]` array during migration.
 */
const TENANT_PERMISSION_MAP: Record<string, string[]> = {
  Manage: ['manage_users', 'manage_spaces', 'manage_content', 'manage_settings', 'manage_billing'],
  Edit: ['manage_content', 'manage_products', 'manage_orders'],
  View: ['view_analytics'],
}

// ── 1. The pure resolver (no IO — exhaustively testable) ─────────────────────

/**
 * Oqtane semantics: an explicit DENY (isAuthorized:false) that matches the user
 * wins over any grant; otherwise any matching grant authorizes; platform admins
 * short-circuit; finally the legacy tenant-permission fallback; else deny-by-default.
 */
export function isAuthorized(
  ctx: GrantContext,
  permissionName: string,
  rows: PermissionRow[] = [],
): boolean {
  if (ctx.isPlatformAdmin) return true

  const roleSet = new Set([...ctx.roles, ROLE_ALL_USERS])

  const matches = (row: PermissionRow) => {
    if (row.roleName && roleSet.has(row.roleName)) return true
    if (rowUserId(row) != null && idEq(rowUserId(row), ctx.userId)) return true
    return false
  }
  const relevant = rows.filter((r) => r.permissionName === permissionName && matches(r))

  // Deny precedence.
  if (relevant.some((r) => r.isAuthorized === false)) return false
  // Any explicit grant.
  if (relevant.some((r) => r.isAuthorized !== false)) return true

  // Legacy fallback: tenant membership permissions cover this permissionName.
  const legacy = TENANT_PERMISSION_MAP[permissionName] || []
  if (legacy.some((k) => ctx.tenantPermissions.includes(k))) return true

  return false
}

// ── 2. Context resolution + can() (the IO layer) ─────────────────────────────

export interface ResolveOpts {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  user: any
  tenantId?: string | number | null
  spaceId?: string | number | null
}

/**
 * Build the GrantContext for a user in a tenant (and optional space). One pass:
 * platform roles → tenant membership (role + permissions[]) → space membership role.
 *
 * SEAM — Enterprise/Diocese trust inheritance ("cool if their Enterprise is cool")
 * is intentionally NOT yet composed here; it slots in as one more roles[] source
 * once the federation re-grain lands. The resolver below is the single choke point,
 * so adding it is local. See [[project_federation_diocese_model]].
 */
export async function resolveGrantContext(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any,
  opts: ResolveOpts,
): Promise<GrantContext> {
  const { user, tenantId, spaceId } = opts
  const userId = user?.id ?? null
  const isAuthenticated = Boolean(userId)
  const platformRoles: string[] = Array.isArray(user?.roles) ? user.roles : []

  const roles = new Set<string>(platformRoles)
  if (isAuthenticated) roles.add(ROLE_REGISTERED)

  let tenantPermissions: string[] = []

  if (isAuthenticated && tenantId != null) {
    try {
      const m = await payload.find({
        collection: 'tenant-memberships',
        where: {
          and: [
            { user: { equals: userId } },
            { tenant: { equals: tenantId } },
            { status: { equals: 'active' } },
          ],
        },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
      const doc = m.docs?.[0]
      if (doc?.role) roles.add(doc.role as string)
      if (Array.isArray(doc?.permissions)) tenantPermissions = doc.permissions as string[]
    } catch {
      /* membership lookup failed — fall through with platform roles only */
    }
  }

  if (isAuthenticated && spaceId != null) {
    try {
      const sm = await payload.find({
        collection: 'space-memberships',
        where: {
          and: [
            { user: { equals: userId } },
            { space: { equals: spaceId } },
            { status: { equals: 'active' } },
          ],
        },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
      const role = sm.docs?.[0]?.role
      if (role) roles.add(role as string)
    } catch {
      /* non-fatal */
    }
  }

  return {
    userId,
    roles: [...roles],
    isPlatformAdmin: Boolean(user) && checkRole(ADMIN_ROLES, user),
    tenantPermissions,
  }
}

export interface CanOpts extends ResolveOpts {
  permissionName: string
  entityName: string
  entityId: string | number
  /** Pre-resolved context (skip the membership queries) — the SiteState fast path. */
  grantContext?: GrantContext
}

/**
 * Resolve + check. Fetches the entity's Permission rows and the user's grant
 * context (unless `grantContext` is supplied), then runs the pure resolver.
 */
export async function can(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any,
  opts: CanOpts,
): Promise<boolean> {
  const ctx = opts.grantContext ?? (await resolveGrantContext(payload, opts))

  // Platform admin short-circuits before we even hit the rows table.
  if (ctx.isPlatformAdmin) return true

  let rows: PermissionRow[] = []
  try {
    const res = await payload.find({
      collection: 'permissions',
      where: {
        and: [
          { entityName: { equals: opts.entityName } },
          { entityId: { equals: String(opts.entityId) } },
          { permissionName: { equals: opts.permissionName } },
        ],
      },
      limit: 200,
      depth: 0,
      overrideAccess: true,
    })
    rows = (res.docs as PermissionRow[]) || []
  } catch {
    /* no rows / table missing → pure resolver falls back to membership-derived grants */
  }

  return isAuthorized(ctx, opts.permissionName, rows)
}

// ── Space visibility (the read-access grain for everything-is-a-channel) ─────
//
// ONE resolver for "which spaces can this user see?", consumed verbatim by
// Spaces.read, Channels.read, and Messages.read so the three never drift. Policy:
//
//   role-inherits-non-private  — an active member of a tenant sees ALL of that
//                                tenant's public + invite_only spaces by ROLE,
//                                with NO per-space membership row required.
//   explicit-private-grants    — `private` spaces (and cross-tenant invites) are
//                                visible only via an active space-membership row.
//
// space-membership rows thus become the explicit-grant + "joined/notifications"
// surface — never the gate for ordinary spaces. Membership drift can no longer
// cost a member access to spaces they should plainly see (the Typer/Tyler bug).
//
// Perf: 3 small depth-0 queries per read request (not per doc). The SiteState
// fast path (cache the visible-id set per request) is the intended optimization;
// see [[project_auth_context_refactor]].

import type { Where } from 'payload'

/** Union of role-derived (non-private) + explicitly-granted space ids. Pure. */
export function mergeVisibleSpaceIds(
  nonPrivate: Array<string | number | null | undefined>,
  explicit: Array<string | number | null | undefined>,
): Array<string | number> {
  const set = new Set<string | number>()
  for (const id of [...nonPrivate, ...explicit]) {
    if (id != null) set.add(id)
  }
  return [...set]
}

/**
 * Resolve the set of space ids a user may see.
 * @returns `true` — see everything (platform admin / system user)
 *          `false` — see nothing (anonymous, or a member of nothing)
 *          `number[]` — the union of non-private tenant spaces + explicit grants
 */
export async function resolveVisibleSpaceIds(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  user: any,
): Promise<true | false | Array<string | number>> {
  if (!user) return false
  if (user.isSystemUser || checkRole(ADMIN_ROLES, user)) return true

  const norm = (rel: unknown): string | number | null =>
    rel != null && typeof rel === 'object' ? (rel as { id: string | number }).id : (rel as string | number | null)

  // A stray grant must never make another member's personal sync feed visible.
  const allowedSpace = (space: {slug?: string; tenant?: unknown}) =>
    !space.slug?.startsWith('my-nimue-') || space.slug === 'my-nimue-' + norm(space.tenant) + '-' + user.id

  // 1. The user's active tenants.
  let tenantIds: Array<string | number> = []
  try {
    const tm = await payload.find({
      collection: 'tenant-memberships',
      where: { and: [{ user: { equals: user.id } }, { status: { equals: 'active' } }] },
      limit: 100,
      depth: 0,
      overrideAccess: true,
    })
    tenantIds = (tm.docs || []).map((d: Record<string, unknown>) => norm(d.tenant)).filter(Boolean) as Array<string | number>
  } catch {
    /* fall through — explicit grants may still apply */
  }

  // 2. Non-private spaces in those tenants → role-inherited visibility.
  let nonPrivate: Array<string | number> = []
  if (tenantIds.length > 0) {
    try {
      const sp = await payload.find({
        collection: 'spaces',
        where: { and: [{ tenant: { in: tenantIds } }, { visibility: { not_equals: 'private' } }] },
        limit: 500,
        depth: 0,
        overrideAccess: true,
      })
      nonPrivate = (sp.docs || []).filter(allowedSpace).map((s: Record<string, unknown>) => s.id as string | number)
    } catch {
      /* non-fatal */
    }
  }

  // 2b. COMMUNITY spaces — the universal town square. Any authenticated user may
  //     see (and post to) a space marked visibility:'community', regardless of
  //     tenant membership. This is what makes a shared "Community" space reachable
  //     by everyone on the node without an invite. Queried globally (no tenant
  //     filter), so it's additive to the user's own tenants' non-private spaces.
  let community: Array<string | number> = []
  try {
    const cs = await payload.find({
      collection: 'spaces',
      where: { visibility: { equals: 'community' } },
      limit: 100,
      depth: 0,
      overrideAccess: true,
    })
    community = (cs.docs || []).filter(allowedSpace).map((s: Record<string, unknown>) => s.id as string | number)
  } catch {
    /* non-fatal */
  }

  // 3. Explicit space-membership grants — covers private spaces + cross-tenant invites.
  let explicit: Array<string | number> = []
  try {
    const sm = await payload.find({
      collection: 'space-memberships',
      where: { and: [{ user: { equals: user.id } }, { status: { equals: 'active' } }] },
      limit: 200,
      depth: 0,
      overrideAccess: true,
    })
    const granted = (sm.docs || []).map((m: Record<string, unknown>) => norm(m.space)).filter(Boolean) as Array<string | number>
    if (granted.length) {
      const resolved = await payload.find({
        collection: 'spaces', where: { id: { in: granted } }, select: { slug: true, tenant: true },
        limit: 200, depth: 0, overrideAccess: true,
      })
      const permitted = new Set((resolved.docs || []).filter(allowedSpace).map((s: {id: string | number}) => String(s.id)))
      explicit = granted.filter(id => permitted.has(String(id)))
    }
  } catch {
    /* non-fatal */
  }

  const ids = mergeVisibleSpaceIds([...nonPrivate, ...community], explicit)
  return ids.length === 0 ? false : ids
}

/**
 * Read-access filter for space-grained collections. `field` is the doc field that
 * holds the space id: `'id'` for the Spaces collection itself, `'space'` for
 * Channels / Messages.
 */
export async function buildSpaceVisibilityFilter(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  user: any,
  field: 'id' | 'space',
): Promise<true | false | Where> {
  const ids = await resolveVisibleSpaceIds(payload, user)
  if (ids === true || ids === false) return ids
  return { [field]: { in: ids } } as Where
}

// ── DM privacy (channel-grained) ──────────────────────────────────────────────
// DMs are the USER's, not a space's (channel-model fold): a DM channel is visible
// to its MEMBERS wherever it lives — even in a space the user can't see (the AI
// Bus). Space visibility alone no longer grants or denies a DM.

/** Ids of the DM channels this user is a member of. */
export async function resolveDmChannelIds(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  user: any,
): Promise<Array<string | number>> {
  if (!user) return []
  try {
    const res = await payload.find({
      collection: 'channels',
      where: { and: [{ type: { equals: 'dm' } }, { members: { in: [user.id] } }] },
      limit: 200,
      depth: 0,
      overrideAccess: true,
    })
    return (res.docs || []).map((c: Record<string, unknown>) => c.id as string | number)
  } catch {
    return []
  }
}

/**
 * Channels.read — space-visible channels PLUS the user's own DM channels
 * (membership-grained, space-independent).
 */
export async function buildChannelReadFilter(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  user: any,
): Promise<true | false | Where> {
  const spaceFilter = await buildSpaceVisibilityFilter(payload, user, 'space')
  if (spaceFilter === true) return true
  if (!user) return false
  const dmBranch: Where = { and: [{ type: { equals: 'dm' } }, { members: { in: [user.id] } }] }
  if (spaceFilter === false) return dmBranch
  return { or: [spaceFilter, dmBranch] }
}

/**
 * Messages.read — messages in visible spaces PLUS messages in the user's own DM
 * channels (via the stable channelRef), wherever those channels live.
 */
export async function buildMessageReadFilter(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  user: any,
): Promise<true | false | Where> {
  const spaceFilter = await buildSpaceVisibilityFilter(payload, user, 'space')
  if (spaceFilter === true) return true
  const dmIds = await resolveDmChannelIds(payload, user)
  if (spaceFilter === false) {
    return dmIds.length ? ({ channelRef: { in: dmIds } } as Where) : false
  }
  if (!dmIds.length) return spaceFilter
  return { or: [spaceFilter, { channelRef: { in: dmIds } } as Where] }
}

// ── Administration (Leo-capable; never in the enforcement path) ──────────────

/** Grant or deny a permission to a role or user on an entity. Upsert by identity. */
export async function setPermission(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any,
  opts: {
    entityName: string
    entityId: string | number
    permissionName: string
    roleName?: string
    userId?: string | number
    isAuthorized?: boolean
    tenantId: string | number
  },
): Promise<void> {
  const where = {
    and: [
      { entityName: { equals: opts.entityName } },
      { entityId: { equals: String(opts.entityId) } },
      { permissionName: { equals: opts.permissionName } },
      opts.roleName
        ? { roleName: { equals: opts.roleName } }
        : { user: { equals: opts.userId } },
    ],
  }
  const existing = await payload.find({ collection: 'permissions', where, limit: 1, depth: 0, overrideAccess: true })
  const data = {
    entityName: opts.entityName,
    entityId: String(opts.entityId),
    permissionName: opts.permissionName,
    roleName: opts.roleName,
    user: opts.userId,
    isAuthorized: opts.isAuthorized !== false,
    tenant: opts.tenantId,
  }
  const doc = existing.docs?.[0]
  if (doc) {
    await payload.update({
      collection: 'permissions',
      id: doc.id,
      data,
      overrideAccess: true,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      overrideLock: true as any,
    })
  } else {
    await payload.create({ collection: 'permissions', data, overrideAccess: true })
  }
}
