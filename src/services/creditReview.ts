import type { PayloadHandler } from 'payload'
import type { Pool } from 'pg'
import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { applyRateLimit } from '@/utilities/apiRateLimiter'
import { lookupHome } from './myNimue'
import { reviewSQL } from './legacyReview'

const input = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('list'),
    offset: z.number().int().nonnegative().max(1000000).default(0),
  }),
  z.strictObject({
    action: z.literal('request'),
    consent: z.literal(true),
    files: z.array(z.number().int().positive().max(2147483647)).min(1).max(100),
  }),
  z.strictObject({
    action: z.literal('review'),
    request: z.uuid(),
    outcome: z.enum(['corroborated', 'insufficient']),
  }),
])
export async function creditStore(
  db: Pick<Pool, 'query'>,
  site: number,
  user: number,
  admin: boolean,
  body: unknown,
  home?: number | null,
) {
  const parsed = input.safeParse(body)
  if (!parsed.success) return { status: 400 }
  const b = parsed.data
  if (b.action === 'list') {
    const result = await db.query(
      'SELECT r.id,r.owner_id,r.media_id,r.requested_at,d.reviewer_id,d.outcome,d.reviewed_at FROM guardian_credit_requests r LEFT JOIN guardian_credit_reviews d ON d.request_id=r.id WHERE r.tenant_id=$1 AND (r.owner_id=$2 OR $3::boolean) ORDER BY (d.outcome IS NULL) DESC,r.requested_at DESC,r.id LIMIT 51 OFFSET $4',
      [site, user, admin, b.offset],
    )
    return {
      status: 200,
      admin,
      user,
      rows: result.rows.slice(0, 50),
      more: result.rows.length > 50,
    }
  }
  if (b.action === 'request') {
    if (!home || new Set(b.files).size !== b.files.length) return { status: 409 }
    const sql =
      'WITH candidates AS (' +
      reviewSQL +
      '), chosen AS (SELECT id FROM candidates WHERE eligible AND id=ANY($4::int[])), inserted AS (INSERT INTO guardian_credit_requests(id,tenant_id,owner_id,media_id) SELECT x.key,$1,$2,x.file FROM unnest($4::int[],$5::uuid[]) AS x(file,key) WHERE (SELECT count(*) FROM chosen)=cardinality($4::int[]) ON CONFLICT DO NOTHING RETURNING id) SELECT count(*)::int AS matches FROM chosen'
    const result = await db.query(sql, [site, user, home, b.files, b.files.map(() => randomUUID())])
    return { status: result.rows[0].matches === b.files.length ? 200 : 409 }
  }
  if (!admin) return { status: 403 }
  const result = await db.query(
    'INSERT INTO guardian_credit_reviews(request_id,reviewer_id,outcome) SELECT r.id,$2,$4 FROM guardian_credit_requests r JOIN media f ON f.id=r.media_id AND f.tenant_id=r.tenant_id WHERE r.tenant_id=$1 AND r.id=$3 AND r.owner_id<>$2 AND f.created_by_id IS NULL ON CONFLICT DO NOTHING RETURNING request_id',
    [site, user, b.request, b.outcome],
  )
  return { status: result.rowCount === 1 ? 200 : 409 }
}
export const creditReview: PayloadHandler = async (req) => {
  const reply = (status: number, result: unknown = {}) =>
    Response.json(result, { status, headers: { 'Cache-Control': 'private, no-store' } })
  if (req.user?.collection !== 'users') return reply(401)
  const host = req.headers.get('host')?.toLowerCase()
  if (
    !host ||
    req.headers.get('origin') !== 'https://' + host ||
    req.headers.get('sec-fetch-site') !== 'same-origin' ||
    req.headers.get('content-type')?.split(';')[0] !== 'application/json'
  )
    return reply(403)
  const limited = applyRateLimit(req, 'default')
  if (limited) return limited
  try {
    const db = (req.payload.db as unknown as { pool: Pool }).pool,
      user = Number(req.user.id)
    const access = await db.query(
      "SELECT t.id,m.role FROM tenants t JOIN tenant_memberships m ON m.tenant_id=t.id WHERE t.domain=$1 AND m.user_id=$2 AND m.status='active'",
      [host === 'spacesangels.com' ? 'www.spacesangels.com' : host, user],
    )
    if (access.rows.length !== 1) return reply(403)
    const { id: site, role } = access.rows[0]
    const body = req.data ?? (await (req as Request).json().catch(() => null))
    const home =
      (body as { action?: string } | null)?.action === 'request'
        ? await lookupHome(req.payload, site, user)
        : null
    const result = await creditStore(db, site, user, role === 'tenant_admin', body, home)
    return reply(result.status, result)
  } catch {
    return reply(503)
  }
}
