import type { PayloadHandler } from 'payload'
import { pool } from './guardianTurn'
import { lookupHome } from './myNimue'
import { verifyTarget } from './portalDirectory'
import { applyRateLimit } from '@/utilities/apiRateLimiter'
import { reviewSQL, noteSQL, validBatch } from './legacyReview'
import { vehicles, isSlot, profileName, journeyKey, mileageCSV } from '@/components/road'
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
    const home = await lookupHome(db, site, owner)
    if (!home || !(await verifyTarget(db, owner, site))) return fail(403)
    const store = pool(db)
    const args = [site, owner, day]
    if (body.action === 'morning' || body.action === 'quests' || body.action === 'quest') {
      if (body.action !== 'morning' && (body.owner !== owner || body.site !== site))
        return fail(403)
      const { dayWindow } = await import('./photoDay')
      if (typeof body.zone !== 'string' || !dayWindow(day, body.zone)) return fail(400)
      const { morningSQL, hoursSQL } = await import('./morning')
      const result = await store.query(morningSQL, [site, owner, home, day, body.zone])
      const brief = { day, ...result.rows[0] }
      const { quests, questNames } = await import('../components/journalCommands')
      const scope = [site, owner, home, day]
      const { kind, state } = body
      if (body.action === 'quest') {
        if (typeof kind !== 'string' || !Object.hasOwn(questNames, kind)) return fail(400)
        if (
          state !== 'undo' &&
          ((state !== 'done' && state !== 'dismissed') ||
            !quests(brief).some((t) => t.kind === kind))
        )
          return fail(400)
      }
      const hours =
        body.action === 'morning'
          ? undefined
          : (await store.query(hoursSQL, [site, owner, home, day, body.zone])).rows
      if (body.action === 'quest') {
        if (state === 'undo') {
          await store.query(
            'delete from angel_journal.quests where tenant_id=$1 and owner_id=$2 and space_id=$3 and day=$4::date and kind=$5',
            [...scope, kind],
          )
        } else {
          const saved = await store.query(
            'insert into angel_journal.quests(tenant_id,owner_id,space_id,day,kind,state) values($1,$2,$3,$4::date,$5,$6) on conflict do nothing returning kind',
            [...scope, kind, state],
          )
          if (!saved.rows.length) return fail(409)
        }
      }
      const timeline = await store.query(
        `select day::text as day,kind,state from angel_journal.quests
 where tenant_id=$1 and owner_id=$2 and space_id=$3
 order by (day=$4::date) desc,decided_at desc,kind limit 25`,
        scope,
      )
      const decisions = timeline.rows.filter((r) => r.day === day)
      if (body.action === 'morning')
        return Response.json(decisions.length ? { ...brief, decisions } : brief, { headers })
      const history = [...decisions, ...timeline.rows.filter((r) => r.day !== day).slice(0, 20)]
      return Response.json({ ...brief, owner, site, hours, decisions, history }, { headers })
    }
    const profileSQL =
      'select slot,name from angel_journal.vehicles where tenant_id=$1 and owner_id=$2'
    async function names() {
      const res = await store.query(profileSQL, [site, owner])
      return Object.fromEntries(res.rows.map((r) => [r.slot, r.name]))
    }
    if (body.action !== 'view') {
      if (body.owner !== owner || body.site !== site) return fail(403)
      if (body.action === 'inspect') {
        if (!validBatch(body.ids) || body.ids.length > 4) return fail(400)
        const { inspectLegacy } = await import('./morning')
        const previews = await inspectLegacy(db, req.user, site, owner, home, body.ids)
        return Response.json({ owner, site, day, previews }, { headers })
      }
      if (body.action === 'export') {
        const result = await store.query(
          `select day::text as day,entry_key as key,label,start_tenths as "start",end_tenths as "end",video_id as video
 from angel_journal.entries where tenant_id=$1 and owner_id=$2 and video_id is null
 and day>=date_trunc('month',$3::date::timestamp) and day<date_trunc('month',$3::date::timestamp)+interval '1 month'
 order by day,created_at,entry_key limit 5001`,
          args,
        )
        if (result.rows.length > 5000) return fail(413)
        return Response.json(
          { site, owner, day, csv: mileageCSV(result.rows, { ...vehicles, ...(await names()) }) },
          { headers },
        )
      }
      if (body.action === 'profile') {
        const { slot, name } = body
        if (!isSlot(slot) || slot === 'none' || typeof name !== 'string' || !profileName(name))
          return fail(400)
        const all = { ...vehicles, ...(await names()) }
        if (
          Object.keys(all).some(
            (k) => k !== slot && all[k].toLowerCase() === name.trim().toLowerCase(),
          )
        )
          return fail(409)
        try {
          await store.query(
            'insert into angel_journal.vehicles(tenant_id,owner_id,slot,name) values($1,$2,$3,$4) on conflict(tenant_id,owner_id,slot) do update set name=excluded.name',
            [site, owner, slot, name.trim()],
          )
        } catch (e) {
          if ((e as { code?: string }).code === '23505') return fail(409)
          throw e
        }
      } else if (body.action === 'note' || body.action === 'undo') {
        if (!validBatch(body.ids)) return fail(400)
        const changed = await store.query(
          body.action === 'note'
            ? noteSQL
            : 'delete from angel_journal.legacy_notes where tenant_id=$1 and owner_id=$2 and space_id=$3 and media_id=any($4::int[]) returning media_id',
          [site, owner, home, body.ids],
        )
        if (changed.rows.length !== body.ids.length) return fail(409)
      } else if (body.action === 'review') {
        // Read only. The inventory is requested separately from everyday mileage.
      } else if (body.action === 'remove') {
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
        if (
          typeof body.vehicle === 'string' &&
          /^v[1-4]$/.test(body.vehicle) &&
          !(await names())[body.vehicle]
        )
          return fail(400)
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
    const report = await store.query(
      `select coalesce(substring(entry_key from '-(van|escape|v[1-4])$'),'none') as slot,count(*)::int trips,
 coalesce(sum(end_tenths-start_tenths) filter(where entry_key like 't-%'),0)::int manual,
 coalesce(sum(end_tenths-start_tenths) filter(where entry_key like 'g-%'),0)::int gps
 from angel_journal.entries where tenant_id=$1 and owner_id=$2 and video_id is null
 and day>=date_trunc('month',$3::date::timestamp) and day<date_trunc('month',$3::date::timestamp)+interval '1 month' group by 1 order by 1`,
      args,
    )
    const profiles = await names()
    const review = ['review', 'note', 'undo'].includes(String(body.action))
      ? (await store.query(reviewSQL + ' order by f.id limit 5001', [site, owner, home])).rows
      : undefined
    return Response.json(
      {
        profiles,
        report: report.rows,
        review,
        owner,
        site,
        day,
        rows,
        today: Number(totals.rows[0].today),
        month: Number(totals.rows[0].month),
      },
      { headers },
    )
  } catch (error) {
    if (error instanceof Error && error.message === 'Personal space requires review')
      return fail(403)
    return fail(503)
  }
}
