import type { PayloadHandler } from 'payload'
import type { Pool, PoolClient } from 'pg'
import { createHash, randomUUID } from 'node:crypto'
import { GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { getR2Client, r2Bucket, r2PublicUrl } from '@/utilities/r2Client'
import { applyRateLimit } from '@/utilities/apiRateLimiter'
import { signedUploadKey, uploadOwner } from './uploadOwner'
import { verifyTarget } from './portalDirectory'
import { ensureHome, defaults, lookupHome } from './myNimue'

const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
export function matchesCopy(src: Uint8Array, copy: Uint8Array, size: number) {
  return size > 0 && size === src.length && size === copy.length && digest(src) === digest(copy)
}
export function eligible(
  f: { creator: number; name: string; bytes: number; mime: string; channel: string },
  user: number,
  site: number,
) {
  return (
    f.creator === user &&
    uploadOwner(f.name, user, site) === user &&
    /^[\w.-]+\.(jpe?g|png|webp)$/i.test(f.name) &&
    ['image/jpeg', 'image/png', 'image/webp'].includes(f.mime) &&
    f.bytes > 0 &&
    f.bytes <= 12 * 1024 * 1024 &&
    defaults.some((c) => c === f.channel)
  )
}
async function source(tx: PoolClient, site: number, user: number, space: number, file: number) {
  const { rows } = await tx.query(
    `select f.created_by_id creator,f.filename name,f.filesize bytes,f.mime_type mime,c.slug channel,f.url
 from messages m join channels c on m.channel_ref_id=c.id and m.space_id=c.space_id and c.tenant_id=m.tenant_id
 join messages_attachments a on a._parent_id=m.id join media f on f.id=a.media_id and f.tenant_id=m.tenant_id
 where m.tenant_id=$1 and m.author_id=$2 and m.space_id=$3 and f.id=$4 and m.status='active' and c.source='native' and c.type='general'
 and m.content->'metadata'->>'autoRouted'='true' and m.content->'metadata'->>'mediaId'=f.id::text and m.content->'metadata'->>'mediaUrl'=f.url
 limit 2 for share of m,f,c,a`,
    [site, user, space, file],
  )
  if (
    rows.length !== 1 ||
    !eligible(rows[0], user, site) ||
    rows[0].url !== r2PublicUrl(rows[0].name)
  )
    throw Error('Review ownership')
  return rows[0]
}
export const suitcase: PayloadHandler = async (req) => {
  const headers = { 'Cache-Control': 'private, no-store' }
  const fail = (status: number) =>
    Response.json(
      { error: 'Check portal access, signed upload, file size and destination.' },
      { status, headers },
    )
  if (req.user?.collection !== 'users') return fail(401)
  const host = req.headers.get('host')
  if (
    !host ||
    req.headers.get('origin') !== 'https://' + host ||
    req.headers.get('sec-fetch-site') !== 'same-origin' ||
    !req.headers.get('content-type')?.startsWith('application/json')
  )
    return fail(403)
  const limited = applyRateLimit(req, 'default')
  if (limited) return limited
  const body =
    (req.data as Record<string, unknown> | undefined) ??
    (await (req as Request).json().catch(() => null))
  const { action, site, target, file } = (body || {}) as {
    action: string
    site: number
    target: number
    file: number
  }
  const user = req.user.id
  if (
    ![site, target, file].every((n) => Number.isSafeInteger(n) && n > 0 && n <= 2147483647) ||
    target === site ||
    !['copy', 'undo', 'preview'].includes(action)
  )
    return fail(400)
  const db = (req.payload.db as unknown as { pool: Pool }).pool
  if (!db?.connect) return fail(503)
  if (
    !(await verifyTarget(req.payload, user, site)) ||
    !(await verifyTarget(req.payload, user, target))
  )
    return fail(403)
  const home = await lookupHome(req.payload, site, user)
  if (!home) return fail(409)
  let cleanup: (() => Promise<unknown>) | undefined
  const tx = await db.connect()
  try {
    await tx.query('begin')
    await tx.query("set local lock_timeout='3s'")
    const sites = await tx.query(
      `select t.id,t.domain from tenants t join tenant_memberships m on m.tenant_id=t.id
   where t.id in ($1,$2) and m.user_id=$3 and m.status='active' and t.status='active' order by t.id for share of t,m`,
      [site, target, user],
    )
    if (sites.rows.length !== 2 || sites.rows.find((t) => t.id === site)?.domain !== host)
      throw Error()
    await tx.query('select pg_advisory_xact_lock($1,$2)', [target, user])
    const token = createHash('sha256')
      .update(JSON.stringify([site, target, user, file]))
      .digest('hex')
    const existing = await tx.query(
      `select id from spaces s where s.tenant_id=$1 and s.slug=$2 and s.visibility='private' and not is_system and not is_main and (select count(*) from space_memberships where space_id=s.id)=1 and exists(select 1 from space_memberships where space_id=s.id and tenant_id=$1 and user_id=$3 and status='active' and role='space_admin') for share`,
      [site, 'my-nimue-' + site + '-' + user, user],
    )
    if (existing.rows.length !== 1 || existing.rows[0].id !== home) throw Error()
    const previous = await tx.query(
      `select id,status,updated_at=created_at pristine from messages where tenant_id=$1 and author_id=$2 and metadata->>'suitcase'=$3 and space_id in (select id from spaces where tenant_id=$1 and slug=concat('my-nimue-',$1::int,'-',$2::int)) for update`,
      [target, user, token],
    )
    if (previous.rows.length > 1) throw Error()
    const old = previous.rows[0]
    if (action === 'undo') {
      if (!old?.pristine || old.status !== 'active') throw Error()
      const result = await tx.query(
        `update messages set status='archived',updated_at=now() where id=$1 and not exists(select 1 from messages where parent_message_id=$1)`,
        [old.id],
      )
      if (result.rowCount !== 1) throw Error()
      await tx.query('commit')
      return Response.json({ state: 'archived' }, { headers })
    }
    if (old) {
      await tx.query('rollback')
      return Response.json({ state: old.status === 'active' ? 'copied' : 'archived' }, { headers })
    }
    const f = await source(tx, site, user, home, file)
    if (action === 'preview') {
      await tx.query('rollback')
      return Response.json(
        { state: 'ready', channel: f.channel, bytes: Number(f.bytes) },
        { headers },
      )
    }
    const client = getR2Client(),
      Bucket = r2Bucket()
    if (!client || !Bucket) throw Error()
    const read = async (Key: string) => {
      const obj = await client.send(new GetObjectCommand({ Bucket, Key }), {
        abortSignal: AbortSignal.timeout(15000),
      })
      if (!obj.Body || obj.ContentLength !== Number(f.bytes)) throw Error()
      return obj.Body.transformToByteArray()
    }
    const data = await read(f.name)
    const Key = signedUploadKey(
      'suitcase-' + randomUUID() + f.name.slice(f.name.lastIndexOf('.')),
      user,
      target,
    )
    const url = r2PublicUrl(Key)
    if (!url.startsWith('https://') || uploadOwner(Key, user, target) !== user) throw Error()
    const space = await ensureHome(tx, target, user)
    const c = await tx.query(
      'select id from channels where tenant_id=$1 and space_id=$2 and slug=$3 for share',
      [target, space, f.channel],
    )
    if (c.rows.length !== 1) throw Error()
    await client.send(
      new PutObjectCommand({ Bucket, Key, Body: data, ContentType: f.mime, IfNoneMatch: '*' }),
      { abortSignal: AbortSignal.timeout(15000) },
    )
    cleanup = () => client.send(new DeleteObjectCommand({ Bucket, Key }))
    if (!matchesCopy(data, await read(Key), Number(f.bytes))) throw Error()
    const media = await tx.query(
      `insert into media(tenant_id,created_by_id,filename,url,mime_type,filesize,alt) values ($1,$2,$3,$4,$5,$6,$7) returning id`,
      [target, user, Key, url, f.mime, f.bytes, 'My Nimue · ' + f.channel],
    )
    const mediaId = media.rows[0].id
    const content = {
      type: 'text',
      text: 'From My Nimue',
      metadata: { autoRouted: true, syncOwner: user, syncSpace: space, mediaId, mediaUrl: url },
    }
    const message = await tx.query(
      `insert into messages(tenant_id,author_id,space_id,channel_ref_id,channel,content,metadata,message_type,created_at,updated_at)
    values ($1,$2,$3,$4,$5,$6,$7,'user',now(),now()) returning id`,
      [target, user, space, c.rows[0].id, f.channel, content, { suitcase: token }],
    )
    await tx.query(
      'insert into messages_attachments(_parent_id,id,_order,media_id) values ($1,$2,1,$3)',
      [message.rows[0].id, randomUUID(), mediaId],
    )
    cleanup = undefined // A lost commit acknowledgement must never delete a possibly linked object.
    await tx.query('commit')
    return Response.json({ state: 'copied' }, { headers })
  } catch {
    await tx.query('rollback')
    if (cleanup)
      await cleanup().catch(() => console.warn('Unlinked suitcase copy requires storage review'))
    return fail(409)
  } finally {
    tx.release()
  }
}
