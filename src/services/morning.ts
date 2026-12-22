import type { Payload, PayloadRequest } from 'payload'
import { pool } from './guardianTurn'
import { reviewSQL } from './legacyReview'
import { r2PublicUrl } from '@/utilities/r2Client'
import { thumb, verifiedKey } from './photoDay'

// Local sync day for the morning card. Never return message content, merchant names or routes.
export const morningSQL = `select count(distinct m.id) filter(where m.channel='photos' and m.content->'metadata'->>'kind'='photo')::int photos,
 count(distinct m.id) filter(where m.content->'metadata'->>'kind'='receipt')::int receipts,
 (select count(*)::int from angel_journal.entries where tenant_id=$1 and owner_id=$2 and day=$4::date and video_id is null) trips,
 (select count(*)::int from angel_journal.entries where tenant_id=$1 and owner_id=$2 and day=$4::date and video_id is not null) videos,
 (select coalesce(sum(end_tenths-start_tenths),0)::int from angel_journal.entries where tenant_id=$1 and owner_id=$2 and day=$4::date) tenths
 from messages m join channels c on c.id=m.channel_ref_id and c.tenant_id=m.tenant_id and c.space_id=m.space_id
 where m.tenant_id=$1 and m.author_id=$2 and m.space_id=$3 and m.status='active' and c.source='native' and c.type='general'
 and m.content->'metadata'->>'autoRouted'='true'
 and m.created_at>=($4::date::timestamp at time zone $5) and m.created_at<(($4::date+1)::timestamp at time zone $5)`

export async function inspectLegacy(
  db: Payload,
  user: PayloadRequest['user'],
  site: number,
  owner: number,
  home: number,
  ids: number[],
) {
  if (user?.collection !== 'users' || Number(user.id) !== owner) return []
  const { rows } = await pool(db).query(
    `select x.id,f.filename,f.filesize,f.url from (${reviewSQL}) x
 join media f on f.id=x.id and f.tenant_id=$1 where x.eligible and x.id=any($4::int[]) and f.mime_type in ('image/png','image/jpeg','image/webp')`,
    [site, owner, home, ids],
  )
  if (!rows.length) return []
  const allowed = await db.find({
    collection: 'media',
    user,
    overrideAccess: false,
    depth: 0,
    limit: 4,
    select: { filename: true },
    where: { and: [{ tenant: { equals: site } }, { id: { in: rows.map((r) => r.id) } }] },
  })
  const previews: { id: number; image: string }[] = []
  for (const { id, filename, filesize, url } of rows) {
    if (
      !allowed.docs.some((d) => d.id === id && d.filename === filename) ||
      !/^[\w.-]+\.(jpe?g|webp|png)$/i.test(filename) ||
      !verifiedKey(filename, owner, site, 'synced') ||
      !url ||
      url !== r2PublicUrl(filename)
    )
      continue
    const image = await thumb({ name: filename, bytes: Number(filesize) })
    if (image) previews.push({ id, image })
  }
  return previews
}

// Hour 24 holds entries recorded outside the selected journal date.
export const hoursSQL = `with events as (
 select extract(hour from m.created_at at time zone $5)::int as hour, m.content->'metadata'->>'kind' kind
 from messages m join channels c on c.id=m.channel_ref_id and c.tenant_id=m.tenant_id and c.space_id=m.space_id
 where m.tenant_id=$1 and m.author_id=$2 and m.space_id=$3 and m.status='active' and c.source='native' and c.type='general'
 and m.content->'metadata'->>'autoRouted'='true'
 and (m.content->'metadata'->>'kind'='receipt' or (m.content->'metadata'->>'kind'='photo' and m.channel='photos'))
 and m.created_at>=($4::date::timestamp at time zone $5) and m.created_at<(($4::date+1)::timestamp at time zone $5)
 union all
 select case when (created_at at time zone $5)::date=$4::date then extract(hour from created_at at time zone $5)::int else 24 end,
 case when video_id is null then 'drive' else 'video' end from angel_journal.entries
 where tenant_id=$1 and owner_id=$2 and day=$4::date
)
select hour,count(*) filter(where kind='photo')::int photos,count(*) filter(where kind='receipt')::int receipts,
count(*) filter(where kind='drive')::int drives,count(*) filter(where kind='video')::int videos
from events group by hour order by hour`
