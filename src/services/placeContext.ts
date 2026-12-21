import type { Payload } from 'payload'
import { pool } from './guardianTurn'
export async function placeContext(
  payload: Payload,
  user: number,
  tenant: number | undefined,
  space: number | undefined,
  channel: string,
  images: { mediaId?: number }[],
) {
  if (!tenant || !space || !channel || channel.length > 120) return ''
  const ids = [
    ...new Set(
      images
        .map((i) => Number(i.mediaId))
        .filter((n) => Number.isSafeInteger(n) && n > 0 && n <= 2147483647),
    ),
  ].slice(0, 12)
  const { rows } = await pool(payload).query(
    `select t.id portal,s.id space,c.id channel,
 array(select f.id from media f where f.tenant_id=t.id and f.created_by_id=$1 and f.id=any($5::int[]) order by f.id) selected
 from tenants t join spaces s on s.tenant_id=t.id join channels c on c.space_id=s.id and c.tenant_id=t.id
 where t.id=$2 and s.id=$3 and c.slug=$4 and t.status='active'
 and exists(select 1 from tenant_memberships where tenant_id=t.id and user_id=$1 and status='active')
 and exists(select 1 from space_memberships where tenant_id=t.id and space_id=s.id and user_id=$1 and status='active')
 and (c.type<>'dm' or exists(select 1 from channels_rels where parent_id=c.id and path='members' and users_id=$1)) limit 2`,
    [user, tenant, space, channel, ids],
  )
  if (rows.length !== 1) return ''
  const current = rows[0]
  return (
    '\nCurrent portal, space, channel and selected creator-owned media IDs. Scope only. Never assume permission or completion. ' +
    JSON.stringify(current)
  )
}
