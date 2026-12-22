import type { PayloadHandler } from 'payload'
import { createHmac } from 'node:crypto'
import { pool } from './guardianTurn'
import { ownsLeoDM } from './merchantReview'
import { applyRateLimit } from '@/utilities/apiRateLimiter'

const positive = (n: unknown, max = 2147483647): n is number =>
  typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= max
const label = (s: unknown) =>
  typeof s === 'string' && s.trim().length <= 80 ? s.trim().replace(/\s+/g, ' ') : ''
export function interval(input: Record<string, unknown>, now = Date.now()) {
  const { room, kind, start, duration, before, after, guests } = input
  const title = label(input.title)
  if (
    !title ||
    !positive(room) ||
    !positive(guests, 100000) ||
    !['Space', 'Service', 'Event'].includes(String(kind)) ||
    typeof kind !== 'string' ||
    typeof start !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:00\.000Z$/.test(start) ||
    !positive(duration, 1440) ||
    typeof before !== 'number' ||
    typeof after !== 'number' ||
    !Number.isInteger(before) ||
    !Number.isInteger(after) ||
    before < 0 ||
    after < 0 ||
    duration + before + after > 1440
  )
    return null
  const t = Date.parse(start)
  if (
    !Number.isFinite(t) ||
    new Date(t).toISOString() !== start ||
    t - before * 60000 < now ||
    t > now + 366 * 86400000
  )
    return null
  const iso = (n: number) => new Date(t + n * 60000).toISOString()
  return {
    room,
    title,
    kind,
    guests,
    start,
    end: iso(duration),
    from: iso(-before),
    until: iso(duration + after),
  }
}

export const facilities: PayloadHandler = async (req) => {
  const reply = (data: object, status = 200) =>
    Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
  const fail = (status: number, error = 'Check portal and manager access.') =>
    reply({ error }, status)
  if (req.user?.collection !== 'users') return fail(401)
  const host = req.headers.get('host')?.toLowerCase()
  const native =
    /^JWT [^ ]+$/i.test(req.headers.get('authorization') || '') && !req.headers.has('cookie')
  if (
    !host ||
    req.headers.get('content-type')?.split(';')[0] !== 'application/json' ||
    (!native &&
      (req.headers.get('origin') !== 'https://' + host ||
        req.headers.get('sec-fetch-site') !== 'same-origin'))
  )
    return fail(403)
  const limited = applyRateLimit(req, 'default')
  if (limited) return limited
  try {
    const b: any = req.data ?? (await (req as Request).json().catch(() => null))
    if (!b || !['load', 'add', 'preview', 'confirm', 'cancel'].includes(b.action)) return fail(400)
    const db = pool(req.payload)
    const sites = await db.query('SELECT id FROM tenants WHERE domain=$1', [
      host === 'spacesangels.com' ? 'www.spacesangels.com' : host,
    ])
    const site = sites.rows[0]?.id,
      owner = Number(req.user.id)
    if (sites.rows.length !== 1 || !positive(site) || !positive(owner)) return fail(403)
    const roles = (req.user as { roles?: string[] }).roles || []
    const dm = native || b.space !== undefined || b.channel !== undefined
    if (dm) {
      if (
        !positive(Number(b.space)) ||
        b.channel !== 'dm-' + owner + '-leo' ||
        b.action === 'add' ||
        b.action === 'cancel' ||
        !(await ownsLeoDM(req.payload, {
          tenantId: site,
          userId: owner,
          spaceId: Number(b.space),
          channelSlug: b.channel,
          roles,
        }))
      )
        return fail(403)
    }
    if (
      !roles.some((role) => ['super_admin', 'admin', 'archangel'].includes(role)) &&
      !(
        await db.query(
          "select 1 from tenant_memberships where tenant_id=$1 and user_id=$2 and status='active' and role in ('tenant_admin','tenant_manager') limit 1",
          [site, owner],
        )
      ).rows.length
    )
      return fail(403)
    if (b.action !== 'load' && (b.owner !== owner || b.site !== site)) return fail(403)
    if (b.action === 'add') {
      const name = label(b.name)
      if (!name || !positive(b.capacity, 100000))
        return fail(400, 'Enter a room name and capacity.')
      await db.query(
        'INSERT INTO guardian_rooms(tenant_id,name,capacity,created_by) VALUES($1,$2,$3,$4)',
        [site, name, b.capacity, owner],
      )
    }
    if (b.action === 'cancel') {
      if (!positive(b.id)) return fail(400)
      const changed = await db.query(
        'UPDATE guardian_reservations SET cancelled_at=now(),cancelled_by=$3 WHERE tenant_id=$1 AND id=$2 AND cancelled_at IS NULL AND upper(occupied)>now() RETURNING id',
        [site, b.id, owner],
      )
      if (!changed.rows.length) return fail(409, 'Refresh the schedule.')
    }
    if (b.action === 'preview' || b.action === 'confirm') {
      const slot = interval(b)
      if (!slot) return fail(400, 'Choose a future time within a year, a title and valid minutes.')
      const { room, guests, kind, title, start, end, from, until } = slot
      const rooms = await db.query(
        'SELECT name,capacity FROM guardian_rooms WHERE tenant_id=$1 AND id=$2 AND capacity >= $3',
        [site, room, guests],
      )
      if (!rooms.rows.length) return fail(400, 'Check room and occupancy limit.')
      const secret = req.payload.secret
      if (!secret) throw Error('Unavailable')
      const sign = (expires: number) =>
        createHmac('sha256', secret)
          .update(JSON.stringify(['facility-v1', site, owner, b.space, b.channel, slot, expires]))
          .digest('hex')
      if (b.action === 'preview') {
        const busy = await db.query(
          "SELECT 1 FROM guardian_reservations WHERE tenant_id=$1 AND room_id=$2 AND cancelled_at IS NULL AND occupied && tstzrange($3,$4,'[)') LIMIT 1",
          [site, room, from, until],
        )
        if (busy.rows.length)
          return fail(409, 'Already reserved during this block. Try another time or room.')
        const expires = Date.now() + 300000
        return reply({ slot, expires, proof: sign(expires) })
      }
      if (!Number.isSafeInteger(b.expires) || b.expires < Date.now() || b.proof !== sign(b.expires))
        return fail(409, 'Check availability again before confirming.')
      const saved = await db.query(
        "INSERT INTO guardian_reservations(tenant_id,room_id,created_by,kind,title,guests,starts_at,ends_at,occupied) SELECT $1,$2,$3,$4,$5,$6,$7,$8,tstzrange($9,$10,'[)') WHERE $9::timestamptz>now() RETURNING id",
        [site, room, owner, kind, title, guests, start, end, from, until],
      )
      if (!saved.rows.length) return fail(409, 'Select a future time.')
      return reply({ reserved: saved.rows[0].id })
    }
    const rooms = (
      await db.query(
        'SELECT id,name,capacity FROM guardian_rooms WHERE tenant_id=$1 ORDER BY name',
        [site],
      )
    ).rows
    const bookings = (
      await db.query(
        'SELECT id,room_id,kind,title,guests,lower(occupied) AS booked_from,upper(occupied) AS booked_until FROM guardian_reservations WHERE tenant_id=$1 AND cancelled_at IS NULL AND upper(occupied)>now() ORDER BY lower(occupied) LIMIT 50',
        [site],
      )
    ).rows
    return reply({ owner, site, rooms, bookings })
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === '23P01') return fail(409, 'Another reservation overlaps. Check a different time.')
    if (code === '23505') return fail(409, 'That room name is already in use.')
    return fail(503, 'Schedule unavailable. Refresh before retrying.')
  }
}
