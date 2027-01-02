import type { Payload, PayloadHandler } from 'payload'
import { randomUUID } from 'node:crypto'
import { pool } from './guardianTurn'
import { portalActor } from './leoBoundary'
export function intent(input: string, previous = '') {
  const quoted = input.match(/["“]([^"”]+)["”]/)?.[1]
  const speech = !!quoted || /\b(said|say|mentioned|talked about|transcript)\b/i.test(input)
  const kind = speech
    ? 'speech'
    : /\b(video|videos|watch|clip|clips)\b/i.test(input)
      ? 'video'
      : /\b(shop|products?|buy)\b/i.test(input)
        ? 'product'
        : /\bevents?\b/i.test(input)
          ? 'event'
          : /\b(photos?|gallery|galleries)\b/i.test(input)
            ? 'gallery'
            : 'post'
  let term = (
    quoted ?? (speech ? input.replace(/^.*?\b(?:said|say|mentioned|talked about|transcript)\b/i, '') : undefined) ??
    input
      .replace(/^.*?\b(?:said|say|mentioned|talked about)\b/i, '')
      .replace(
        /\b(please|find|show|search|where|when|did|i|we|me|for|from|in|videos?|watch|clips?|posts?|articles?|the|a|of|on|about|photos?|gallery|galleries|events?|products?|shop|buy|only|latest|recent|list|all|can|you|my|our|that|with)\b/gi,
        ' ',
      )
  )
    .replaceAll('’',"'").replace(/[^\p{L}\p{N}' -]/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ')
  if (previous && /\b(only|those|these|instead)\b/i.test(input) && /^(those|these)?$/.test(term)) term = previous
  return { term, kind }
}
export async function discover(payload: Payload, tenant: number, input: string, previous = '') {
  const { term, kind } = intent(input, previous)
  const run = (sql: string) => pool(payload).query(sql, [tenant, '%' + term + '%'])
  if (!term && kind === 'speech')
    return { term, items: [], answer: 'What words should I look for? Put the phrase in quotes.' }
  if (kind === 'product' || kind === 'event') {
    const product = kind === 'product'
    const rows = (
      await run(
        product
          ? "select title,slug from products where tenant_id=$1 and deleted_at is null and _status='published' and title ilike $2 and slug is not null order by updated_at desc limit 8"
          : "select title,slug from events where tenant_id=$1 and status::text in ('upcoming','live','completed') and title ilike $2 and slug is not null order by start_date_time desc limit 8",
      )
    ).rows
    return {
      term,
      answer: rows.length ? 'Open a match to see details.' : 'No public matches here.',
      items: rows.map((r) => ({
        title: r.title,
        path: (product ? '/products/' : '/events/') + encodeURIComponent(r.slug),
      })),
    }
  }
  const requireVideo = kind === 'video' || kind === 'speech'
  const rows = (
    await run(
      "select p.title,p.slug,p.source_type,p.source_url,t.start_sec,t.content from posts p left join lateral (select start_sec,content from post_transcript_chunks c where c.tenant_id=p.tenant_id and c.post_id=p.id and c.chunk_kind='transcript' and $2 <> '%%' and c.content ilike $2 order by start_sec limit 1) t on true where p.tenant_id=$1 and p._status='published' and p.access='public' and (p.published_on is null or p.published_on<=now()) and p.slug is not null " +
        (requireVideo ? " and p.source_type='youtube' " : '') +
        (kind === 'gallery'
          ? ' and exists(select 1 from posts_blocks_gallery g where g._parent_id=p.id) '
          : '') +
        (kind === 'speech'
          ? ' and t.content is not null '
          : ' and (p.title ilike $2 or p.geo_location_name ilike $2 or t.content is not null) ') +
        ' order by (p.title ilike $2) desc,p.published_on desc nulls last,p.id desc limit 8',
    )
  ).rows
  const items = rows.map((r) => {
    const second = Math.max(0, Math.floor(Number(r.start_sec) || 0))
    const index = String(r.content || '')
      .toLowerCase()
      .indexOf(term.toLowerCase())
    const path = '/posts/' + encodeURIComponent(r.slug)
    return {
      title: r.title,
      path: path + (r.content ? '?t=' + second : ''),
      second: r.content ? second : null,
      excerpt: r.content
        ? String(r.content).slice(Math.max(0, index - 50), index + term.length + 90)
        : undefined,
      video: r.source_type === 'youtube',
    }
  })
  return {
    term,
    items,
    answer: items.length
      ? kind === 'speech'
        ? 'I found these words in indexed transcripts. Times point to the start of each matching passage.'
        : 'Here are the closest matches in this portal.'
      : 'No public matches here. Try a shorter phrase. Some videos have no transcript yet.',
  }
}
const requests = new Map<string, { until: number; count: number }>()
export const converse: PayloadHandler = async (req) => {
  const reply = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
  const host = req.headers.get('host')?.toLowerCase().split(':')[0]
  if (!host) return reply({}, 400)
  const body = await (req as Request).json().catch(() => null)
  if (!body || typeof body.action !== 'string') return reply({}, 400)
  const db = pool(req.payload)
  const sites = await db.query('select id,slug from tenants where domain=$1', [
    host === 'spacesangels.com' ? 'www.spacesangels.com' : host,
  ])
  if (sites.rows.length !== 1) return reply({}, 404)
  const site = sites.rows[0],
    tenant = Number(site.id)
  const actor =
    req.user?.collection === 'users'
      ? await portalActor(req.payload, host, Number(req.user.id))
      : null
  const owner = actor ? Number(req.user?.id) : 0
  const context = { portal: site.slug, owner, tenant }
  if (body.action === 'context') return reply(context)
  if (body.tenant !== tenant || body.owner !== owner) return reply({}, 409)
  const writing = ['ask', 'change', 'delete'].includes(body.action)
  const origin = req.headers.get('origin')
  if (
    writing &&
    origin &&
    origin !== 'https://' + host &&
    origin !== 'https://localhost' &&
    origin !== 'capacitor://localhost'
  )
    return reply({}, 403)
  if (!owner) {
    if (body.action !== 'ask') return reply({}, 401)
    const enabled = await db.query(
      "select 1 from pages_blocks_conversation b join pages p on p.id=b._parent_id where p.tenant_id=$1 and p._status='published' and p.access='public' and b.allow_guests limit 1",
      [tenant],
    )
    if (!enabled.rows.length) return reply({}, 403)
  }
  const args = [tenant, owner]
  if (body.action === 'list')
    return reply({
      threads: (
        await db.query(
          'select id,title,pinned,archived,updated_at,revision from guardian_conversations where tenant_id=$1 and owner_id=$2 order by pinned desc,updated_at desc limit 200',
          args,
        )
      ).rows,
    })
  const id = body.id
  if (
    id != null &&
    (typeof id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id))
  )
    return reply({}, 400)
  const clause = ' where tenant_id=$1 and owner_id=$2 and id=$3'
  const row =
    id && owner
      ? (
          await db.query(
            'select id,title,turns,revision,pinned,archived from guardian_conversations' + clause,
            [...args, id],
          )
        ).rows[0]
      : null
  if (id && !row) return reply({}, 404)
  if (body.action === 'open' && row) return reply(row)
  if (row && row.revision !== body.revision) return reply({}, 409)
  const check = clause + ' and revision=$4 returning id,revision'
  const version = [...args, id, row?.revision]
  if (body.action === 'delete' && row)
    return (await db.query('delete from guardian_conversations' + check, version)).rows.length
      ? reply({ ok: true })
      : reply({}, 409)
  if (body.action === 'change' && row) {
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 100) : row.title
    if (!title) return reply({}, 400)
    return (
      await db.query(
        'update guardian_conversations set title=$5,pinned=$6,archived=$7,revision=revision+1' +
          check,
        [...version, title, body.pinned === true, body.archived === true],
      )
    ).rows.length
      ? reply({ ok: true })
      : reply({}, 409)
  }
  const q = typeof body.question === 'string' ? body.question.trim() : ''
  if (body.action !== 'ask' || q.length < 2 || q.length > 180 || (row?.turns.length || 0) >= 60)
    return reply({}, 400)
  const key = tenant + ':' + (owner || req.headers.get('cf-connecting-ip') || 'guest')
  const now = Date.now()
  if (requests.size > 5000) for (const [k, v] of requests) if (v.until < now) requests.delete(k)
  let bucket = requests.get(key)
  if (!bucket || bucket.until < now) {
    bucket = { until: now + 60000, count: 0 }
    requests.set(key, bucket)
  }
  if (++bucket.count > (owner ? 40 : 15)) return reply({}, 429)
  const result = await discover(req.payload, tenant, q, row?.turns.at(-1)?.term)
  const turn = { question: q, ...result, at: new Date().toISOString() }
  if (!owner) return reply({ turn })
  const saved = row
    ? await db.query(
        'update guardian_conversations set turns=turns || $5::jsonb,updated_at=now(),revision=revision+1' +
          check,
        [...version, JSON.stringify([turn])],
      )
    : await db.query(
        'insert into guardian_conversations(tenant_id,owner_id,id,title,turns) values($1,$2,$3,$4,$5) returning id,revision',
        [...args, randomUUID(), q.slice(0, 100), JSON.stringify([turn])],
      )
  return saved.rows.length ? reply({ ...saved.rows[0], turn }) : reply({}, 409)
}
