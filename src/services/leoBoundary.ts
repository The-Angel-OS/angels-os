import type { Payload, Where } from 'payload'
import {sharedPairs,pairRead} from './people'
import { ownsLeoDM } from './merchantReview'
import { pool } from './guardianTurn'

export { isLeoThread } from '../utilities/privateChannel'
export async function portalActor(payload: Payload, host: string | null, user: number) {
  if (!host || !Number.isSafeInteger(user) || user <= 0) return null
  const domain = host.toLowerCase().replace(/:\d+$/, '')
  const { rows } = await pool(payload).query(
    "select t.id,t.slug,m.role from tenants t join tenant_memberships m on m.tenant_id=t.id where t.domain=$1 and m.user_id=$2 and m.status='active'",
    [domain === 'spacesangels.com' ? 'www.spacesangels.com' : domain, user],
  )
  if (rows.length !== 1) return null
  return { tenantId: Number(rows[0].id), slug: String(rows[0].slug), role: String(rows[0].role) }
}

export async function privateActor(
  payload: Payload,
  host: string | null,
  userId: number,
  spaceId: number,
  channelSlug: string,
) {
  if (!Number.isSafeInteger(spaceId) || spaceId <= 0 || channelSlug !== 'dm-' + userId + '-leo')
    return null
  const actor = await portalActor(payload, host, userId)
  if (
    !actor ||
    !(await ownsLeoDM(payload, { tenantId: actor.tenantId, spaceId, userId, channelSlug }))
  )
    return null
  return actor
}

const common = new Set(['get_daily_bread', 'query_availability', 'list_membership_plans'])
const management = new Set([
  'query_products',
  'query_posts',
  'query_site_content',
  'query_bookings',
  'query_spaces',
  'query_events',
  'query_orders',
  'create_post',
  'create_post_from_media',
  'update_post',
  'add_gallery_to_page',
  'query_media',
  'list_channel_media',
  'get_theme_settings',
  'get_page_hero',
  'get_agenda',
  'query_booking_revenue',
  'list_availability',
  'query_event_registrations',
])
export function allowedPortalTool(name: string, role: string) {
  return (
    common.has(name) || (['tenant_admin', 'tenant_manager'].includes(role) && management.has(name))
  )
}
export function explicitTarget(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  return Object.entries(value).some(
    ([k, v]) =>
      /^(?:target|source)?(?:tenant|portal|enterprise)(?:_?(?:id|slug|domain))?$/i.test(k) ||
      explicitTarget(v),
  )
}
export async function recheckTool(
  payload: Payload,
  tenantId: number,
  userId: number,
  spaceId: number,
  channelSlug: string,
  name: string,
  input: unknown,
) {
  if (
    explicitTarget(input) ||
    !(await ownsLeoDM(payload, { tenantId, userId, spaceId, channelSlug }))
  )
    return false
  const { rows } = await pool(payload).query(
    "select role from tenant_memberships where tenant_id=$1 and user_id=$2 and status='active'",
    [tenantId, userId],
  )
  return rows.length === 1 && allowedPortalTool(name, rows[0].role)
}

export async function leoReadScope(
  payload: Payload,
  host: string | null,
  user: number,
  base: boolean | Where,
): Promise<Where> {
  const allowed: Where[] = []
  // PostgreSQL NOT ILIKE on the scalar slug. Preserve legacy null channels.
  const ordinary: Where = {
    or: [{ channel: { not_like: 'dm-%' } }, { channel: { exists: false } }],
  }
  if (base) allowed.push(base === true ? ordinary : { and: [base, ordinary] })
  if (host && Number.isSafeInteger(user) && user > 0) {
    try {
      const actor = await portalActor(payload, host, user)
      if (actor) {
        const slug = 'dm-' + user + '-leo'
        const { rows } = await pool(payload).query(
          "select space_id from channels where tenant_id=$1 and slug=$2 and type='dm' limit 2",
          [actor.tenantId, slug],
        )
        const spaceId = Number(rows[0]?.space_id)
        if (
          rows.length === 1 &&
          (await ownsLeoDM(payload, {
            tenantId: actor.tenantId,
            userId: user,
            spaceId,
            channelSlug: slug,
          }))
        )
          allowed.push({
            and: [
              { tenant: { equals: actor.tenantId } },
              { space: { equals: spaceId } },
              { channel: { equals: slug } },
            ],
          })
        allowed.push({and:[{tenant:{equals:actor.tenantId}},{channel:{equals:'dm-'+user+'-nimue'}}]})
        const pairs=await sharedPairs(payload,actor.tenantId,user)
        allowed.push(...pairs.map(pairRead))
      }
    } catch {
      /* storage failures never grant private reads */
    }
  }
  return allowed.length ? { or: allowed } : { id: { exists: false } }
}

// Private Leo may only reuse the caller's own local images on a specific existing post.
export async function privateGallerySources(
  payload: Payload,
  tenant: number,
  user: number,
  input: Record<string, unknown>,
) {
  const ids = input.imageIds
  if (
    !tenant ||
    !user ||
    input.collection !== 'posts' ||
    !Number.isSafeInteger(input.docId) ||
    Number(input.docId) <= 0 ||
    (input.mode !== undefined && !['append', 'new_block'].includes(String(input.mode))) ||
    (input.imageUrls !== undefined &&
      (!Array.isArray(input.imageUrls) || input.imageUrls.length)) ||
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 40 ||
    new Set(ids).size !== ids.length ||
    !ids.every((i) => Number.isSafeInteger(i) && i > 0)
  )
    return false
  const result = await payload.find({
    collection: 'media',
    depth: 0,
    limit: ids.length,
    overrideAccess: true,
    where: {
      and: [{ id: { in: ids } }, { tenant: { equals: tenant } }, { createdBy: { equals: user } }],
    },
  })
  return ids.every((id) =>
    result.docs.some(
      (m) =>
        m.id === id &&
        Number(m.tenant) === tenant &&
        Number(m.createdBy) === user &&
        m.mimeType?.startsWith('image/'),
    ),
  )
}
