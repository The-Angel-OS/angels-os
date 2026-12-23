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

// Resolve each occurrence in the requested wall clock, including DST boundaries.
export function weeklyIntervals(input: Record<string, unknown>, now = Date.now()) {
  const count = input.weeks === undefined ? 1 : input.weeks
  const first = interval(input, now)
  if (!first || !positive(count, 12)) return null
  if (count === 1) return [first]
  if (
    input.kind !== 'Space' ||
    input.source != null ||
    typeof input.zone !== 'string' ||
    !input.zone ||
    input.zone.length > 80
  )
    return null
  let fmt: Intl.DateTimeFormat
  try {
    fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: input.zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
  } catch {
    return null
  }
  const wall = (ms: number) => {
    const parts = Object.fromEntries(fmt.formatToParts(ms).map((p) => [p.type, Number(p.value)]))
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute)
  }
  const anchor = wall(Date.parse(first.start))
  const result: NonNullable<ReturnType<typeof interval>>[] = []
  for (let i = 0; i < count; i++) {
    const target = anchor + i * 7 * 86400000
    const offsets = new Set(
      [-1, 0, 1].map((day) => {
        const time = target + day * 86400000
        return wall(time) - time
      }),
    )
    const possible = Array.from(offsets, (o) => target - o).filter((t) => wall(t) === target)
    if (possible.length !== 1) return null
    const next = interval({ ...input, start: new Date(possible[0]).toISOString() }, now)
    if (!next || (!i && next.start !== first.start)) return null
    result.push(next)
  }
  return result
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
      const source = b.source ?? null
      if (source !== null && (!positive(source) || !['Event', 'Service'].includes(b.kind)))
        return fail(400)
      const series = weeklyIntervals(b)
      const slot = series?.[0]
      if (!series || !slot)
        return fail(
          400,
          'Choose a future time within a year, a title and valid minutes. Check each weekly date for clock changes.',
        )
      const { room, guests, kind, title, start, end, from, until } = slot
      const rooms = await db.query(
        'SELECT name,capacity FROM guardian_rooms WHERE tenant_id=$1 AND id=$2 AND capacity >= $3',
        [site, room, guests],
      )
      if (!rooms.rows.length) return fail(400, 'Check room and occupancy limit.')
      const table = kind === 'Event' ? 'events' : 'bookings'
      const eligible =
        kind === 'Event'
          ? "status='upcoming' AND capacity_max_attendees BETWEEN 1 AND $6"
          : "status='confirmed' AND $6::int>=1"
      const match = `SELECT id FROM ${table} WHERE id=$1 AND tenant_id=$2 AND start_date_time=$3 AND end_date_time=$4 AND left(regexp_replace(trim(title),'[[:space:]]+',' ','g'),80)=$5 AND ${eligible}`
      if (source && !(await db.query(match, [source, site, start, end, title, guests])).rows.length)
        return fail(
          409,
          'The linked item changed or exceeds the guest count. Refresh the calendar.',
        )
      const secret = req.payload.secret
      if (!secret) throw Error('Unavailable')
      const sign = (expires: number) =>
        createHmac('sha256', secret)
          .update(
            JSON.stringify([
              'facility-v1',
              site,
              owner,
              b.space,
              b.channel,
              series,
              source,
              expires,
            ]),
          )
          .digest('hex')
      if (series.length > 1) {
        const dates = series.map((s) => s.start)
        const args = [site, room, series.map((s) => s.from), series.map((s) => s.until)]
        if (b.action === 'preview') {
          const blocked = await db.query(
            `SELECT n::int AS occurrence FROM unnest($3::timestamptz[], $4::timestamptz[]) WITH ORDINALITY AS d(lo,hi,n)
          WHERE EXISTS (SELECT 1 FROM guardian_reservations r WHERE r.tenant_id=$1 AND r.room_id=$2 AND r.cancelled_at IS NULL AND r.occupied && tstzrange(lo, hi,'[)')) ORDER BY n`,
            args,
          )
          if (blocked.rows.length)
            return fail(
              409,
              'Room busy in week ' +
                blocked.rows.map((r) => r.occurrence).join(', ') +
                '. No dates reserved. Change room or time.',
            )
          const expires = Date.now() + 300000
          return reply({ slot, series, expires, proof: sign(expires) })
        }
        if (
          !Number.isSafeInteger(b.expires) ||
          b.expires < Date.now() ||
          b.proof !== sign(b.expires)
        )
          return fail(409, 'Check the full series again.')
        // One insert. The exclusion constraint rolls back every occurrence on any conflict.
        const saved = await db.query(
          `INSERT INTO guardian_reservations(tenant_id,room_id,created_by,kind,title,guests,starts_at,ends_at,occupied)
        SELECT $1,$2,$5,'Space',$6,$7,dt,finish,tstzrange(lo,hi,'[)')
        FROM unnest($3::timestamptz[], $4::timestamptz[], $8::timestamptz[], $9::timestamptz[]) AS d(lo,hi,dt,finish)
        WHERE $10::timestamptz>now() RETURNING id`,
          [...args, owner, title, guests, dates, series.map((s) => s.end), from],
        )
        if (!saved.rows.length) return fail(409, 'Check the start time again.')
        return reply({ reserved: saved.rows[0].id, count: saved.rows.length })
      }

      if (b.action === 'preview') {
        const busy = await db.query(
          "SELECT 1 FROM guardian_reservations WHERE tenant_id=$1 AND room_id=$2 AND cancelled_at IS NULL AND occupied && tstzrange($3,$4,'[)') LIMIT 1",
          [site, room, from, until],
        )
        if (busy.rows.length) {
          // A linked appointment cannot be shifted by changing its room.
          const choices = await db.query(
            `SELECT r.id,r.name,$3::timestamptz + n*interval '15 minutes' AS start
            FROM guardian_rooms r CROSS JOIN generate_series(0,$7::int) AS g(n)
            WHERE r.tenant_id=$1 AND r.capacity >= $2 AND (n=0 OR r.id=$6)
            AND NOT EXISTS (SELECT 1 FROM guardian_reservations b WHERE b.tenant_id=$1 AND b.room_id=r.id
              AND b.cancelled_at IS NULL AND b.occupied && tstzrange($4::timestamptz+n*interval '15 minutes',$5::timestamptz+n*interval '15 minutes','[)'))
            ORDER BY n,r.name LIMIT 3`,
            [site, guests, start, from, until, room, source ? 0 : 96],
          )
          return reply(
            {
              error: 'Already reserved during this block. Check another opening.',
              choices: choices.rows,
            },
            409,
          )
        }
        const expires = Date.now() + 300000
        return reply({ slot, expires, proof: sign(expires) })
      }
      if (!Number.isSafeInteger(b.expires) || b.expires < Date.now() || b.proof !== sign(b.expires))
        return fail(409, 'Check availability again before confirming.')
      const args = [site, room, owner, kind, title, guests, start, end, from, until, source]
      // Revalidate inside the statement and lock the linked record against a concurrent reschedule.
      const guard = source
        ? ` FROM (SELECT id FROM ${table} WHERE id=$11 AND tenant_id=$1 AND start_date_time=$7 AND end_date_time=$8
        AND left(regexp_replace(trim(title),'[[:space:]]+',' ','g'),80)=$5 AND ${eligible.replace('$6', '($6::int)')} FOR UPDATE) AS locked`
        : ''
      const saved = await db.query(
        `INSERT INTO guardian_reservations(tenant_id,room_id,created_by,kind,title,guests,starts_at,ends_at,occupied,source_id)
        SELECT $1,$2,$3,$4,$5,$6,$7,$8,tstzrange($9,$10,'[)'),$11 ${guard} WHERE $9::timestamptz>now() RETURNING id`,
        args,
      )
      if (!saved.rows.length) return fail(409, 'Refresh and check the linked item and start time.')
      return reply({ reserved: saved.rows[0].id })
    }
    const rooms = (
      await db.query(
        'SELECT id,name,capacity FROM guardian_rooms WHERE tenant_id=$1 ORDER BY name',
        [site],
      )
    ).rows
    const first = b.week ? Date.parse(b.week) : Date.now()
    if (!Number.isFinite(first) || Math.abs(first - Date.now()) > 380 * 86400000) return fail(400)
    const range = [
      site,
      new Date(first).toISOString(),
      new Date(first + 8 * 86400000).toISOString(),
    ]
    const sources = (
      await db.query(
        `SELECT 'Event' AS kind,id,left(regexp_replace(trim(title),'[[:space:]]+',' ','g'),80) AS title,start_date_time AS start,end_date_time AS finish,capacity_max_attendees::int AS guests
      FROM events WHERE tenant_id=$1 AND status='upcoming' AND start_date_time >= $2 AND start_date_time < $3
      UNION ALL SELECT 'Service',id,left(regexp_replace(trim(title),'[[:space:]]+',' ','g'),80),start_date_time,end_date_time,1
      FROM bookings WHERE tenant_id=$1 AND status='confirmed' AND start_date_time >= $2 AND start_date_time < $3
      ORDER BY start LIMIT 501`,
        range,
      )
    ).rows
    const bookings = (
      await db.query(
        "SELECT id,room_id,source_id,kind,title,guests,lower(occupied) AS booked_from,upper(occupied) AS booked_until FROM guardian_reservations WHERE tenant_id=$1 AND cancelled_at IS NULL AND occupied && tstzrange($2,$3,'[)') ORDER BY lower(occupied) LIMIT 501",
        range,
      )
    ).rows
    return reply({
      owner,
      site,
      rooms,
      bookings: bookings.slice(0, 500),
      sources: sources.slice(0, 500),
      truncated: sources.length > 500 || bookings.length > 500,
    })
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code === '23P01') return fail(409, 'Another reservation overlaps. Check a different time.')
    if (code === '23505') return fail(409, 'Room name or linked reservation already in use.')
    return fail(503, 'Schedule unavailable. Refresh before retrying.')
  }
}
