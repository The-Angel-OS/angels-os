import { readStory, blankStory } from '@/components/journal'
import { journalLayout, summaryForDay } from './daySummary'
import type { Payload, PayloadHandler } from 'payload'
import { GetObjectCommand } from '@aws-sdk/client-s3'
import sharp from 'sharp'
import { getR2Client, r2Bucket, r2PublicUrl } from '@/utilities/r2Client'
import { applyRateLimit } from '@/utilities/apiRateLimiter'
import { canManagePortal } from '@/utilities/canManagePortal'
import { checkPhotoblogCapability } from '@/utilities/mediaQuotas'
import { lookupHome } from './myNimue'
import { verifyTarget } from './portalDirectory'
import { ownsLeoDM } from './merchantReview'
import { pool } from './guardianTurn'
import { uploadOwner } from './uploadOwner'

type Photo = {
  legacy?: boolean
  id: number
  name: string
  stamp: string
  clock: string
  url: string
  bytes: number
}
// Only for rows already bound to the same creator, author, private space, attachment and R2 URL.
export function verifiedKey(name: string, user: number, site: number, clock: string) {
  const owner = uploadOwner(name, user, site)
  return owner === user || (clock === 'synced' && owner === undefined && !name.includes('-aos1-'))
}
export function dayWindow(date: string, zone: string) {
  if (!/^20\d\d-\d\d-\d\d$/.test(date) || typeof zone !== 'string' || !zone || zone.length > 80)
    return null
  try {
    const noon = new Date(date + 'T12:00:00Z')
    if (noon.toISOString().slice(0, 10) !== date) return null
    const tz = new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone
    if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+\-]+)*$/.test(tz)) return null
    return {
      zone: tz,
      start: new Date(+noon - 36 * 3600000).toISOString(),
      end: new Date(+noon + 36 * 3600000).toISOString(),
    }
  } catch {
    return null
  }
}
export async function timeline(
  payload: Payload,
  site: number,
  user: number,
  home: number,
  date: string,
  zone: string,
  viewer?: import('payload').PayloadRequest['user'],
) {
  const window = dayWindow(date, zone)
  if (!window) throw Error('Invalid day')
  const { rows } = await pool(payload).query(
    `select distinct f.id,(f.created_by_id is null) legacy,f.filename name,f.filesize bytes,f.url,coalesce(m.content->'metadata'->>'sourceTime',to_char(m.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) stamp,
 case when m.content->'metadata'->>'sourceTime' is null then 'synced' else m.content->'metadata'->>'sourceClock' end clock
 from messages m join channels c on c.id=m.channel_ref_id and c.tenant_id=m.tenant_id and c.space_id=m.space_id
 join messages_attachments a on a._parent_id=m.id join media f on f.id=a.media_id and f.tenant_id=m.tenant_id
 where m.tenant_id=$1 and m.author_id=$2 and m.space_id=$3 and m.status='active' and (f.created_by_id=$2 or (f.created_by_id is null and m.content->'metadata'->>'sourceTime' is null and m.content->'metadata'->>'syncOwner' is null
 and not exists(select 1 from messages_attachments other join messages msg on other._parent_id=msg.id where other.media_id=f.id and msg.author_id is distinct from $2)))
 and c.source='native' and c.type='general' and c.slug='photos' and f.mime_type in ('image/jpeg','image/webp','image/png')
 and m.content->'metadata'->>'mediaId'=f.id::text and m.content->'metadata'->>'mediaUrl'=f.url
 and m.content->'metadata'->>'autoRouted'='true' and coalesce(m.content->'metadata'->>'sourceKind','photo')='photo' and m.content->'metadata'->>'kind'='photo'
 and coalesce(m.content->'metadata'->>'syncOwner',($2::integer)::text)=($2::integer)::text
 and ((m.content->'metadata'->>'sourceTime'>=$4 and m.content->'metadata'->>'sourceTime'<$5)
 or (m.content->'metadata'->>'sourceTime' is null and m.created_at >= $6::timestamptz and m.created_at < $7::timestamptz))
 order by stamp,f.id limit 3001`,
    [site, user, home, window.start, window.end, window.start, window.end],
  )
  if (rows.length > 3000) throw Error('Too many photos')
  const fmt = new Intl.DateTimeFormat('sv-SE', {
    timeZone: window.zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const legacy = rows.filter((r) => r.legacy).map((r) => r.id)
  const readable = new Set<number>()
  if (viewer?.collection === 'users' && Number(viewer.id) === user) {
    for (let i = 0; i < legacy.length; i += 100) {
      const access = await payload.find({
        collection: 'media',
        user: viewer,
        overrideAccess: false,
        depth: 0,
        limit: 100,
        select: { filename: true },
        where: { and: [{ tenant: { equals: site } }, { id: { in: legacy.slice(i, i + 100) } }] },
      })
      for (const doc of access.docs) readable.add(Number(doc.id))
    }
  }
  const seen = new Set<number>()
  return (rows as Photo[]).flatMap((row) => {
    if (
      !Number.isSafeInteger(row.id) ||
      seen.has(row.id) ||
      (row.legacy && (row.clock !== 'synced' || !readable.has(row.id))) ||
      !['taken', 'added', 'snap', 'synced'].includes(row.clock) ||
      !Number.isFinite(Date.parse(row.stamp)) ||
      new Date(row.stamp).toISOString() !== row.stamp ||
      !/^[\w.-]+\.(jpe?g|png|webp)$/i.test(row.name) ||
      !verifiedKey(row.name, user, site, row.clock) ||
      row.url !== r2PublicUrl(row.name)
    )
      return []
    const local = fmt.format(new Date(row.stamp))
    if (!local.startsWith(date)) return []
    seen.add(row.id)
    return [{ ...row, time: local.slice(-5) }]
  })
}
export async function thumb(photo: Pick<Photo, 'name' | 'bytes'>) {
  try {
    const client = getR2Client(),
      Bucket = r2Bucket()
    if (!client || !Bucket || !(photo.bytes > 0 && photo.bytes <= 12582912)) return ''
    const obj = await client.send(new GetObjectCommand({ Bucket, Key: photo.name }), {
      abortSignal: AbortSignal.timeout(6000),
    })
    if (!obj.Body || obj.ContentLength !== Number(photo.bytes)) return ''
    const buf = await obj.Body.transformToByteArray()
    const jpg = await sharp(buf, { limitInputPixels: 50000000 })
      .rotate()
      .resize(300, 300, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 73 })
      .toBuffer()
    return 'data:image/jpeg;base64,' + jpg.toString('base64')
  } catch {
    return ''
  }
}
export function selectPhotos<T extends { id: number }>(rows: T[], ids: unknown) {
  if (
    !Array.isArray(ids) ||
    !ids.length ||
    ids.length > 20 ||
    ids.some((id) => !Number.isSafeInteger(id) || id < 1)
  )
    return null
  const selected = rows.filter((p) => ids.includes(p.id))
  return selected.length === ids.length ? selected : null
}
export const photoDay: PayloadHandler = async (req) => {
  const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization, Cookie, Origin' }
  const fail = (status: number) =>
    Response.json({ error: 'Photo day unavailable' }, { status, headers })
  if (req.user?.collection !== 'users') return fail(401)
  const host = req.headers.get('host')
  const native =
    /^JWT [^ ]+$/i.test(req.headers.get('authorization') || '') && !req.headers.get('cookie')
  if (
    !host ||
    !req.headers.get('content-type')?.startsWith('application/json') ||
    (!native &&
      (req.headers.get('origin') !== 'https://' + host ||
        req.headers.get('sec-fetch-site') !== 'same-origin'))
  )
    return fail(403)
  const limited = applyRateLimit(req, 'default')
  if (limited) return limited
  const body = (req.data ?? (await (req as Request).json().catch(() => null))) as Record<
    string,
    unknown
  > | null
  if (!body) return fail(400)
  const { date, zone, page, space, channel, action, ids } = body
  if (
    typeof date !== 'string' ||
    typeof zone !== 'string' ||
    !dayWindow(date, zone) ||
    typeof page !== 'number' ||
    !Number.isInteger(page) ||
    page < 0 ||
    page > 374 ||
    typeof space !== 'number' ||
    !Number.isSafeInteger(space) ||
    space < 1 ||
    typeof channel !== 'string' ||
    (action !== 'view' && action !== 'draft')
  )
    return fail(400)
  try {
    const db = req.payload,
      user = Number(req.user.id)
    const sites = await db.find({
      collection: 'tenants',
      depth: 0,
      limit: 2,
      overrideAccess: true,
      select: { name: true },
      where: { domain: { equals: host === 'spacesangels.com' ? 'www.spacesangels.com' : host } },
    })
    if (sites.docs.length !== 1) return fail(403)
    const site = Number(sites.docs[0].id)
    if (
      !(await verifyTarget(db, user, site)) ||
      !(await ownsLeoDM(db, { tenantId: site, spaceId: space, userId: user, channelSlug: channel }))
    )
      return fail(403)
    const home = await lookupHome(db, site, user)
    if (!home) return fail(409)
    const canDraft =
      (await canManagePortal(db, req.user, site)) &&
      (await checkPhotoblogCapability(db, { tenantId: site, user: req.user })).allowed
    if (action === 'draft' && !canDraft) return fail(403)
    const rows = await timeline(db, site, user, home, date, zone, req.user)
    if (action === 'draft') {
      const selected = selectPhotos(rows, ids)
      if (!selected) return fail(409)
      const journal = body.journal as { story?: unknown; order?: unknown } | undefined
      const story = journal === undefined ? blankStory() : readStory(journal?.story)
      if (!story) return fail(400)
      const order = journal === undefined ? selected.map((p) => p.id) : journal?.order
      if (
        !Array.isArray(order) ||
        order.length !== selected.length ||
        !selectPhotos(selected, order)
      )
        return fail(409)
      const title = story.title || 'Photo journal · ' + date
      const post = await db.create({
        collection: 'posts',
        draft: true,
        overrideAccess: true,
        depth: 0,
        data: {
          tenant: site,
          title,
          slug: 'photo-day-' + date + '-' + crypto.randomUUID(),
          authors: [user],
          _status: 'draft',
          layout: journalLayout(story, order),
        } as never,
      })
      return Response.json({ draft: post.id }, { status: 201, headers })
    }
    const summary =
      body.journal === true
        ? await summaryForDay(db, site, user, home, date, zone, rows)
        : undefined
    const slice = rows.slice(page * 8, page * 8 + 8)
    const items = []
    for (let i = 0; i < slice.length; i += 2) {
      items.push(
        ...(await Promise.all(
          slice
            .slice(i, i + 2)
            .map(async (p) => ({ id: p.id, clock: p.clock, time: p.time, image: await thumb(p) })),
        )),
      )
    }
    return Response.json(
      { kind: 'photo-day', version: 1, items, total: rows.length, canDraft, summary },
      { headers },
    )
  } catch {
    return fail(503)
  }
}
