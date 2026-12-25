import {LeoOverview} from '@/components/LeoOverview'
import {CreditDesk} from '@/components/CreditDesk'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { getPayload } from 'payload'
import config from '@payload-config'
import { lookupHome } from '@/services/myNimue'
import { pool } from '@/services/guardianTurn'
import { Transfer } from './Transfer'
import { eligible } from '@/services/suitcase'
import { verifyTarget } from '@/services/portalDirectory'
import {TripBook} from '@/components/TripBook'
import { Suitcase } from './Suitcase'

export const dynamic = 'force-dynamic'
export default async function MyNimue() {
  const h = await headers()
  const payload = await getPayload({ config })
  const { user } = await payload.auth({ headers: h })
  if (!user || user.collection !== 'users') redirect('/login?redirect=/dashboard/my-nimue')
  const host = h.get('host')?.toLowerCase().split(':')[0]
  const sites = await payload.find({
    collection: 'tenants',
    depth: 0,
    limit: 2,
    overrideAccess: true,
    where: {
      domain: {
        equals: host === 'spacesangels.com' ? 'www.spacesangels.com' : host || 'invalid.invalid',
      },
    },
    select: { name: true },
  })
  if (sites.docs.length !== 1) return <p>Open My Nimue on the portal you selected for sync.</p>
  const site = sites.docs[0]
  const owner = Number(user.id)
  const grants = await payload.count({
    collection: 'tenant-memberships',
    overrideAccess: true,
    where: { tenant: { equals: site.id }, user: { equals: owner }, status: { equals: 'active' } },
  })
  let home
  try {
    home = grants.totalDocs ? await lookupHome(payload, site.id, owner) : null
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'Personal space requires review') throw error
    return (
      <section className="max-w-xl space-y-4 p-5" role="alert">
        <h1 className="text-3xl font-semibold">My Nimue</h1>{grants.totalDocs>0&&<><LeoOverview user={String(owner)}/><CreditDesk/></>}
        <h2 className="text-lg font-medium">Private space needs a membership review</h2>
        <p>Your journal and uploads are hidden. Ask a portal administrator to confirm that this
          space is private and has just one member, its original owner.</p>
        <p>After the membership check, reopen My Nimue. You do not need to set up sync again.</p>
        <Link className="underline" href="/dashboard">Back to Overview</Link>
      </section>
    )
  }
  if (!home)
    return (
      <section className="max-w-xl space-y-4 p-5">
        <h1 className="text-3xl font-semibold">My Nimue</h1>{grants.totalDocs>0&&<><LeoOverview user={String(owner)}/><CreditDesk/></>}
        <p>
          You have no personal sync space here yet. In Nimue, open Camera Sync, choose a portal you
          own and select Use My Nimue. Then review the channels and enable sync.
        </p>
        <Link className="underline" href="/learn">
          Open the guide
        </Link>
      </section>
    )
  const args = [site.id, home, owner]
  const conn = pool(payload)
  const channels = await conn.query(
    `select c.slug,c.name,count(m.id)::int as entries,max(m.created_at) as latest
    from channels c left join messages m on m.space_id=c.space_id and m.tenant_id=c.tenant_id
      and m.author_id=$3 and m.channel_ref_id=c.id and m.status='active'
    where c.tenant_id=$1 and c.space_id=$2 and c.type='general' and c.source='native'
    group by c.id order by c.is_default desc,c.id`,
    args,
  )
  const inventory = await conn.query(
    `select f.filename as name,f.created_by_id as creator,f.mime_type as mime,f.id as "mediaId",f.created_at as "uploadedAt",f.filesize as bytes,
    case when f.created_by_id=$3 then 'verified' else 'review' end as ownership,
    bool_or(m.metadata->>'review'='owner-confirmed' and m.metadata->>'legacySourceId' is not null) as restored,
    array_agg(distinct c.slug order by c.slug) as channels
    from messages m join channels c on c.id=m.channel_ref_id and c.tenant_id=m.tenant_id and c.space_id=m.space_id
    join media f on f.tenant_id=m.tenant_id and f.id::text=m.content->'metadata'->>'mediaId'
    where m.tenant_id=$1 and m.space_id=$2 and m.author_id=$3 and m.status='active'
      and m.content->'metadata'->>'autoRouted'='true' and (f.created_by_id=$3 or f.created_by_id is null)
      and c.source='native' and c.type='general' group by f.id order by f.id limit 5001`,
    args,
  )
  const canRecord=await verifyTarget(payload,owner,site.id)
  const portable = canRecord
    ? inventory.rows
        .filter(
          (row) =>
            row.channels.length === 1 &&
            eligible({ ...row, channel: row.channels[0] }, owner, site.id),
        )
        .map((row) => Number(row.mediaId))
    : []
  const pending=inventory.rows.filter(r=>r.ownership==='review').length
 const capped=inventory.rows.length>5000
 const items = inventory.rows.map(({ mediaId, uploadedAt, bytes, ownership, channels, restored }) => ({
    restored:restored===true,
    mediaId,
    uploadedAt,
    bytes,
    ownership,
    channels,
  }))
  return (
    <section className="mx-auto max-w-4xl space-y-7 py-5">
      <header>
        <p className="text-sm text-muted-foreground">{site.name} · Personal space</p>
        <h1 className="mt-2 text-3xl font-semibold">My Nimue</h1>
        <p className="mt-2">
          Open a channel to review your feed. Shared media stays in the portal library.
        </p>
      </header>
<section className="rounded-xl border bg-card p-5 space-y-2">
 <h2 className="font-semibold">Sync and ownership</h2>
 <p>{canRecord?'Selected sync portal. Check Camera Sync on your device for upload status.':'This portal is not your verified sync target. Check the destination in Nimue before recording.'}</p>
 <p>{capped?'First 5,001 files only · ':''}{inventory.rows.length-pending} with your creator credit · {pending} missing creator credit · {portable.length} eligible for transfer</p>
 {pending>0&&<p><a className="underline" href="#ownership-review">Review missing credits</a> in Suitcase inventory. {canRecord?'Open Journeys & verified videos, then Check older uploads for private previews. Acknowledging an upload leaves ownership unchanged.':'Return to the sync target for journal checks.'}</p>}
 <a className="underline" href="#my-files">Inspect files</a>
 </section>
      <div className="grid gap-3 sm:grid-cols-3">
        {channels.rows.map((c) => (
          <Link
            key={c.slug}
            href={'/dashboard/spaces/' + home + '/' + encodeURIComponent(c.slug)}
            className="rounded-xl border bg-card p-5 hover:border-primary"
          >
            <div className="text-sm font-semibold">#{c.slug} ↗</div>
            <div className="my-3 text-3xl font-medium">{c.entries}</div>
            <small>
              {c.latest
                ? 'Latest ' + new Date(c.latest).toISOString().slice(0, 10)
                : 'Waiting for first sync'}
            </small>
          </Link>
        ))}
      </div>
      {canRecord&&<TripBook expectedOwner={owner} expectedSite={site.id}/>}
      <div id="my-files" />
      <><LeoOverview user={String(owner)}/><CreditDesk/></>
      <Suitcase site={site.id} space={home} items={JSON.parse(JSON.stringify(items))} />
      <Transfer site={site.id} files={portable} />
      <p className="text-sm">
        Use your usual Leo conversation to ask about these channel counts. Files can still be
        available by direct link.
      </p>
    </section>
  )
}
