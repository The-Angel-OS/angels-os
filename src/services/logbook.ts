import type { PayloadHandler } from 'payload'
import { pool } from './guardianTurn'
import { lookupHome } from './myNimue'
import { verifyTarget } from './portalDirectory'
import { applyRateLimit } from '@/utilities/apiRateLimiter'
import { journeyKey, mileageCSV } from '@/components/road'
import { entry } from '@/components/journeyMath'

export const logbook: PayloadHandler = async (req) => {
  const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization, Cookie, Origin' }
  const fail = (status: number) =>
    Response.json(
      { error: 'Check the active sync portal and journey details.' },
      { status, headers },
    )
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
  const day = body?.day
  if (
    !body ||
    typeof day !== 'string' ||
    !/^20\d\d-\d\d-\d\d$/.test(day) ||
    !Number.isFinite(Date.parse(day)) ||
    new Date(day).toISOString().slice(0, 10) !== day
  )
    return fail(400)
  try {
    const db = req.payload,
      owner = Number(req.user.id)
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
    if (!(await verifyTarget(db, owner, site)) || !(await lookupHome(db, site, owner)))
      return fail(403)
    const store = pool(db)
    const args = [site, owner, day]
    if (body.action !== 'view') {
      if (body.owner !== owner || body.site !== site) return fail(403)
      if (body.action === 'export') {
        const result = await store.query(
          `select day::text as day,entry_key as key,label,start_tenths as "start",end_tenths as "end",video_id as video
 from angel_journal.entries where tenant_id=$1 and owner_id=$2 and video_id is null
 and day>=date_trunc('month',$3::date::timestamp) and day<date_trunc('month',$3::date::timestamp)+interval '1 month'
 order by day,created_at,entry_key limit 5001`,
          args,
        )
        if (result.rows.length > 5000) return fail(413)
        return Response.json({ site, owner, day, csv: mileageCSV(result.rows) }, { headers })
      }
      if (body.action === 'remove') {
        if (
          typeof body.key !== 'string' ||
          (!journeyKey.test(body.key) && !/^v-[\w-]{11}$/.test(body.key))
        )
          return fail(400)
        await store.query(
          'delete from angel_journal.entries where tenant_id=$1 and owner_id=$2 and day=$3 and entry_key=$4',
          [...args, body.key],
        )
      } else {
        const next = entry(body)
        if (!next) return fail(400)
        const inserted = await store.query(
          `insert into angel_journal.entries(tenant_id,owner_id,day,entry_key,label,start_tenths,end_tenths,video_id)
 values($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing returning entry_key`,
          [...args, next.key, next.label, next.start, next.end, next.video],
        )
        if (!inserted.rows.length) return fail(409)
      }
    }
    const { rows } = await store.query(
      `select entry_key as key,label,start_tenths as "start",end_tenths as "end",video_id as video
 from angel_journal.entries where tenant_id=$1 and owner_id=$2 and day=$3 order by created_at desc,entry_key limit 100`,
      args,
    )
    const totals = await store.query(
      `select coalesce(sum(end_tenths-start_tenths) filter(where day=$3::date),0) as today,
 coalesce(sum(end_tenths-start_tenths),0) as month from angel_journal.entries
 where tenant_id=$1 and owner_id=$2 and day>=date_trunc('month',$3::date::timestamp) and day<date_trunc('month',$3::date::timestamp)+interval '1 month'`,
      args,
    )
    return Response.json(
      {
        owner,
        site,
        day,
        rows,
        today: Number(totals.rows[0].today),
        month: Number(totals.rows[0].month),
      },
      { headers },
    )
  } catch {
    return fail(503)
  }
}
