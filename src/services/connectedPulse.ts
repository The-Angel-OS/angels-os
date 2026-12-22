import type { Payload, PayloadHandler } from 'payload'
import { reviewSQL } from './legacyReview'
import { pool } from './guardianTurn'
import { lookupHome } from './myNimue'

export async function personalPulse(payload: Payload, site: number, user: number) {
  const db = pool(payload)
  const active = await db.query(
    "select 1 from tenant_memberships where tenant_id=$1 and user_id=$2 and status='active' limit 1",
    [site, user],
  )
  if (!active.rows.length) return null
  const space = await lookupHome(payload, site, user)
  if (!space) return { space: null, entries: 0, review: 0, latest: null }
  const { rows } = await db.query(
    `select count(distinct m.id) filter(where m.created_at>=now()-interval '24 hours')::int entries,
 (select count(*)::int from (${reviewSQL}) checks where not (coalesce(eligible,false) and noted)) review,max(m.created_at) latest
 from messages m join channels c on c.id=m.channel_ref_id and c.space_id=m.space_id and c.tenant_id=m.tenant_id
 join messages_attachments a on a._parent_id=m.id
 join media f on f.id=a.media_id and f.tenant_id=m.tenant_id and f.id::text=m.content->'metadata'->>'mediaId'
 where m.tenant_id=$1 and m.author_id=$2 and m.space_id=$3 and m.status='active' and c.source='native' and c.type='general'
 and m.content->'metadata'->>'autoRouted'='true' and (f.created_by_id is null or f.created_by_id=$2)`,
    [site, user, space],
  )
  return {
    space,
    entries: Number(rows[0].entries),
    review: Number(rows[0].review),
    latest: rows[0].latest as Date | null,
  }
}
export const pulseHandler: PayloadHandler = async (req) => {
  const headers = { 'Cache-Control': 'private, no-store' }
  if (req.user?.collection !== 'users') return new Response(null, { status: 401, headers })
  const host = req.headers.get('host')?.toLowerCase().split(':')[0]
  const sites = await pool(req.payload).query(
    "select id from tenants where domain=$1 and status='active' limit 2",
    [host === 'spacesangels.com' ? 'www.spacesangels.com' : host],
  )
  let data
  try {
    data =
      sites.rows.length === 1
        ? await personalPulse(req.payload, sites.rows[0].id, req.user.id)
        : null
  } catch (error) {
    if (error instanceof Error && error.message === 'Personal space requires review')
      return Response.json({ error: 'Personal space requires review' }, { status: 409, headers })
    throw error
  }
  return data ? Response.json(data, { headers }) : new Response(null, { status: 403, headers })
}
export async function operatingPulse(payload: Payload) {
  const { rows } = await pool(payload)
    .query(`select (select count(*)::int from guardian_patch_reviews where decision is null) pending,
 (select count(*)::int from payload_jobs where completed_at is null and has_error is true) failures`)
  return { pending: Number(rows[0].pending), failures: Number(rows[0].failures) }
}
type Input = {
  manager: boolean
  admin: boolean
  personal: Awaited<ReturnType<typeof personalPulse>>
  ops: Awaited<ReturnType<typeof operatingPulse>> | null
  commerce: string | null
  plans: number | null
  drafts: number
}
export function overviewCards(x: Input) {
  const cards: { title: string; detail: string; path: string }[] = []
  function add(title: string, detail: string, path: string) {
    cards.push({ title, detail, path })
  }
  if (x.personal) {
    add(
      'My Nimue',
      x.personal.space
        ? x.personal.entries + ' added in 24h · ' + x.personal.review + ' need ownership review'
        : 'Prepare your personal channels',
      'my-nimue',
    )
    add('Field notes', 'Review research questions and sources', 'guardian/field-notes')
    add('Guardian quests', 'Find a mission or finish a report', 'guardian/quests')
  }
  if (x.manager) {
    add('Publishing', x.drafts + ' page and post drafts · Open posts', 'posts?status=draft')
    add('Shop readiness', x.commerce ?? 'Check provider connections', 'products')
    add(
      'Memberships',
      x.plans === null ? 'Review your tiers' : x.plans + ' configured tiers',
      'memberships',
    )
  }
  if (x.admin) {
    add(
      'Engineering queue',
      x.ops ? x.ops.pending + ' pending decisions' : 'Review proposals',
      'guardian/engineering',
    )
    add(
      'Background jobs',
      x.ops ? x.ops.failures + ' unresolved errors' : 'Review job status',
      'admin/jobs',
    )
    add('AI costs', 'Review usage by model and portal', 'ai-costs')
    add('Captain’s briefing', 'Inspect health checks and recent activity', 'guardian/bridge')
  }
  return cards
}
