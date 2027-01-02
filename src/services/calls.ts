import { randomUUID } from 'node:crypto'
import type { PayloadHandler } from 'payload'
import { sharedPairs } from './people'
import { portalActor } from './leoBoundary'
import { pool } from './guardianTurn'
export const calls: PayloadHandler = async (req) => {
  const out = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
  if (req.user?.collection !== 'users') return out({}, 401)
  const host = req.headers.get('host'),
    owner = Number(req.user.id)
  const origin = req.headers.get('origin')
  if (origin && !['https://' + host, 'https://localhost', 'capacitor://localhost'].includes(origin))
    return out({}, 403)
  const actor = await portalActor(req.payload, host, owner)
  if (!actor) return out({}, 403)
  const data = await (req as Request).json().catch(() => null)
  if (!data) return out({}, 400)
  const db = pool(req.payload),
    tenant = actor.tenantId
  if (data.action === 'poll') {
    const { rows } = await db.query(
      "select id,channel_id,caller,started,started>now()-interval '45 seconds' as ringing from guardian_calls where tenant_id=$1 and recipient=$2 and closed is null and started>now()-interval '24 hours' order by started desc limit 8",
      [tenant, owner],
    )
    if (!rows.length) return out({ calls: [] })
    const pairs = await sharedPairs(req.payload, tenant, owner)
    return out({
      calls: rows.flatMap((r) => {
        const p = pairs.find((p) => p.id === r.channel_id && p.participants.includes(r.caller))
        return p
          ? [
              {
                id: r.id,
                space: p.space_id,
                slug: p.slug,
                from: r.caller,
                ringing: r.ringing,
                started: r.started,
              },
            ]
          : []
      }),
    })
  }
  if (data.action === 'ring') {
    const pair = (await sharedPairs(req.payload, tenant, owner)).find(
      (p) => String(p.space_id) === data.space && p.slug === data.slug,
    )
    if (!pair) return out({}, 403)
    const peer = pair.participants.find((id: number) => id !== owner)
    const { rows } = await db.query(
      "insert into guardian_calls(id,tenant_id,channel_id,caller,recipient) select $1,$2,$3,$4,$5 where not exists(select 1 from guardian_calls where caller=$4 and started>now()-interval '60 seconds') returning id",
      [randomUUID(), tenant, pair.id, owner, peer],
    )
    return rows.length ? out(rows[0]) : out({}, 429)
  }
  if (
    !['dismiss', 'leave', 'answer'].includes(data.action) ||
    typeof data.id !== 'string' ||
    !/^[0-9a-f-]{36}$/.test(data.id)
  )
    return out({}, 400)
  await db.query(
    'update guardian_calls set closed=now(),answered=$4 where tenant_id=$1 and id=$2 and ' +
      (data.action === 'leave' ? 'caller' : 'recipient') +
      "=$3 and closed is null"+(data.action==="leave"?" and started>now()-interval '45 seconds'":""),
    [tenant, data.id, owner, data.action === 'answer'],
  )
  return out({ ok: true })
}
