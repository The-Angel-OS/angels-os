import type { PayloadHandler } from 'payload'
import type { Pool } from 'pg'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { applyRateLimit } from '@/utilities/apiRateLimiter'

const positive = z.string().regex(/^[1-9]\d{0,3}$/)
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const minute = z.number().int().min(0).max(1439)
const name = z.string().trim().min(1).max(80)
const minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
export const day = z
  .strictObject({
    fields: z.strictObject({
      room: name,
      provider: name,
      capacity: positive,
      opens: time,
      closes: time,
      guests: positive,
      start: time,
      duration: z.string().regex(/^[1-9]\d{0,2}$/),
      buffer: z.string().regex(/^\d{1,3}$/),
    }),
    requests: z
      .array(
        z.strictObject({
          id: z.number().int().min(1).max(2147483647),
          week: z.number().int().min(1).max(12),
          start: minute,
          end: minute,
          from: minute,
          until: minute,
          guests: positive,
        }),
      )
      .max(24)
      .optional(),
    bookings: z
      .array(
        z.strictObject({
          week: z.number().int().min(1).max(12).optional(),
          start: minute,
          end: minute,
          from: minute,
          until: minute,
          guests: positive,
        }),
      )
      .max(96),
  })
  .refine(({ fields: f, bookings: b, requests = [] }) => {
    const open = minutes(f.opens),
      close = minutes(f.closes)
    return (
      open < close &&
      requests.every(
        (x, i) =>
          (!i || requests[i - 1].id < x.id) &&
          x.from >= open &&
          x.from <= x.start &&
          x.start < x.end &&
          x.end - x.start <= 999 &&
          x.start - x.from === x.until - x.end &&
          x.until <= close &&
          Number(x.guests) <= Number(f.capacity),
      ) &&
      b.every(
        (x, i) =>
          (!i || (x.week ?? 1) >= (b[i - 1].week ?? 1)) &&
          x.from >= (i && (x.week ?? 1) === (b[i - 1].week ?? 1) ? b[i - 1].until : open) &&
          x.from <= x.start &&
          x.start < x.end &&
          x.end - x.start <= 999 &&
          x.start - x.from === x.until - x.end &&
          x.until <= close &&
          Number(x.guests) <= Number(f.capacity),
      )
    )
  })
const input = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('load') }),
  z.strictObject({ action: z.literal('save'), revision: z.uuid().nullable(), snapshot: day }),
  z.strictObject({ action: z.literal('remove'), revision: z.uuid() }),
])
export async function practiceStore(
  db: Pick<Pool, 'query'>,
  site: number,
  user: number,
  body: unknown,
) {
  const parsed = input.safeParse(body)
  if (!parsed.success) return { status: 400 }
  const b = parsed.data
  const keys = [site, user]
  if (b.action === 'load') {
    const row = (
      await db.query(
        'SELECT revision,snapshot FROM guardian_practice_days WHERE tenant_id=$1 AND owner_id=$2',
        keys,
      )
    ).rows[0]
    return { status: 200, revision: row?.revision ?? null, snapshot: row?.snapshot ?? null }
  }
  if (b.action === 'remove') {
    const deleted = await db.query(
      'DELETE FROM guardian_practice_days WHERE tenant_id=$1 AND owner_id=$2 AND revision=$3',
      [...keys, b.revision],
    )
    return { status: deleted.rowCount === 1 ? 200 : 409, revision: null }
  }
  const revision = randomUUID(),
    args = [...keys, revision, b.snapshot]
  const result =
    b.revision === null
      ? await db.query(
          'INSERT INTO guardian_practice_days(tenant_id,owner_id,revision,snapshot) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',
          args,
        )
      : await db.query(
          // A pre-queue client must not silently discard a saved waitlist.
          `UPDATE guardian_practice_days SET revision=$3,snapshot=$4,updated_at=now()
           WHERE tenant_id=$1 AND owner_id=$2 AND revision=$5
           AND ($4::jsonb ? 'requests' OR coalesce(jsonb_array_length(snapshot::jsonb->'requests'),0)=0)`,
          [...args, b.revision],
        )
  return result.rowCount === 1 ? { status: 200, revision } : { status: 409 }
}
export const practiceDay: PayloadHandler = async (req) => {
  const respond = (status: number, data: unknown = {}) =>
    Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
  if (req.user?.collection !== 'users') return respond(401)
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
    return respond(403)
  const limited = applyRateLimit(req, 'default')
  if (limited) return limited
  try {
    const db = (req.payload.db as unknown as { pool: Pool }).pool
    const access = await db.query(
      "SELECT DISTINCT t.id FROM tenants t JOIN tenant_memberships m ON m.tenant_id=t.id WHERE t.domain=$1 AND m.user_id=$2 AND m.status='active'",
      [host === 'spacesangels.com' ? 'www.spacesangels.com' : host, req.user.id],
    )
    if (access.rows.length !== 1) return respond(403)
    const result = await practiceStore(
      db,
      access.rows[0].id,
      Number(req.user.id),
      req.data ?? (await (req as Request).json().catch(() => null)),
    )
    return respond(result.status, result)
  } catch {
    return respond(503)
  }
}
