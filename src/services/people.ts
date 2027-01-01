import type { Payload, Where } from 'payload'
import { pool } from './guardianTurn'
import { dmSlugFor } from '@/utilities/dmRoster'

export const humanDM = (slug: unknown) =>
  typeof slug === 'string' && /^dm-[1-9]\d*-[1-9]\d*$/.test(slug)
export async function peerAllowed(payload: Payload, tenant: number, self: number, target: unknown) {
  const other = Number(target)
  if (
    !Number.isSafeInteger(other) ||
    other <= 0 ||
    other === self ||
    String(other) !== String(target)
  )
    return false
  const { rows } = await pool(payload).query(
    "select distinct m.user_id from tenant_memberships m join users u on u.id=m.user_id where m.tenant_id=$1 and m.user_id in ($2,$3) and m.status='active' and coalesce(u.is_system_user,false)=false",
    [tenant, self, other],
  )
  return rows.length === 2
}
// Human threads follow the pair. Do not use the AI Bus's wider membership.
export async function sharedPairs(payload: Payload, tenant: number, self: number) {
  const { rows } = await pool(payload).query(
    `select c.id,c.tenant_id,c.space_id,c.slug,array_agg(distinct r.users_id) as participants
 from channels c join spaces s on s.id=c.space_id and s.tenant_id=c.tenant_id
 join channels_rels r on r.parent_id=c.id and r.path='members'
 where c.type='dm' and c.slug ~ '^dm-[0-9]+-[0-9]+$'
 and exists(select 1 from channels_rels mine where mine.parent_id=c.id and mine.path='members' and mine.users_id=$2)
 group by c.id having count(distinct r.users_id)=2 and bool_and(exists(
 select 1 from tenant_memberships m where m.user_id=r.users_id and m.status='active' and m.tenant_id=$1))`,
    [tenant, self],
  )
  return rows.filter((row) => validPair(row, self))
}
export function validPair(row: { participants: number[]; slug: string }, self: number) {
  const ids = row.participants?.map(Number)
  return (
    ids?.length === 2 &&
    ids.includes(self) &&
    ids[0] !== ids[1] &&
    humanDM(row.slug) &&
    row.slug === dmSlugFor(ids[0], ids[1])
  )
}
export function pairRead(row: { tenant_id: number; space_id: number; slug: string }): Where {
  return {
    and: [
      { tenant: { equals: row.tenant_id } },
      { space: { equals: row.space_id } },
      { channel: { equals: row.slug } },
    ],
  }
}
export async function pairChannel(
  payload: Payload,
  host: string | null,
  user: number,
  space: unknown,
  slug: string,
) {
  if (!humanDM(slug)) return null
  const { portalActor } = await import('./leoBoundary')
  const actor = await portalActor(payload, host, user)
  if (!actor) return null
  const matches = (await sharedPairs(payload, actor.tenantId, user)).filter(
    (r) => Number(r.space_id) === Number(space) && r.slug === slug,
  )
  return matches.length === 1 ? Number(matches[0].id) : null
}
