import type { Payload } from 'payload'
import { pool } from './guardianTurn'
import { videoId, type DaySummary, type Story } from '../components/journal'
import { createLexicalContent, createParagraphNode } from '@/utilities/lexicalHelpers'

export async function summaryForDay(
  db: Payload,
  site: number,
  user: number,
  home: number,
  date: string,
  zone: string,
  photos: { time: string }[],
): Promise<DaySummary> {
  const periods = [0, 0, 0]
  for (const p of photos) {
    const hour = Number(p.time.slice(0, 2))
    periods[hour < 12 ? 0 : hour < 18 ? 1 : 2]++
  }
  // Only local minutes and counts of the viewer's own sync events. Never pull private message bodies into the draft.
  const { rows } = await pool(db).query(
    `select count(*)::int activity,
 array_agg(distinct (extract(hour from m.created_at at time zone $5)::int*60+extract(minute from m.created_at at time zone $5)::int))
 filter(where m.content->'metadata'->>'kind' in ('receipt','odometer','fuel_pump')) anchors,count(*) filter(where m.channel='receipts')::int receipts,
 (select count(*)::int from angel_journal.entries where tenant_id=$1 and owner_id=$2 and day=$4::date and video_id is null) trips,
 (select coalesce(sum(end_tenths-start_tenths),0)::int from angel_journal.entries where tenant_id=$1 and owner_id=$2 and day=$4::date) tenths,
 (select count(*)::int from angel_journal.entries where tenant_id=$1 and owner_id=$2 and day=$4::date and video_id is not null) linked from messages m
 where m.tenant_id=$1 and m.author_id=$2 and m.space_id=$3 and m.status='active'
 and m.content->'metadata'->>'autoRouted'='true'
 and m.created_at >= ($4::date::timestamp at time zone $5) and m.created_at < (($4::date + 1)::timestamp at time zone $5)`,
    [site, user, home, date, zone],
  )
  const posts = await pool(db).query(
    `select title,source_url from posts where tenant_id=$1 and _status='published' and access='public' and source_type='youtube'
 and published_on >= ($2::date::timestamp at time zone $3) and published_on < (($2::date+1)::timestamp at time zone $3)
 and published_on<=now() order by published_on,id limit 24`,
    [site, date, zone],
  )
  const videos: DaySummary['videos'] = []
  for (const p of posts.rows) {
    const id = videoId(p.source_url)
    if (id && !videos.some((v) => v.id === id))
      videos.push({ id, title: String(p.title || 'Video').slice(0, 120) })
    if (videos.length === 8) break
  }
  return {
    periods,
    ...(rows[0]?.anchors?.length ? { anchors: rows[0].anchors } : {}),
    receipts: rows[0]?.receipts,
    trips: rows[0]?.trips,
    tenths: rows[0]?.tenths,
    linked: rows[0]?.linked,
    activity: rows[0]?.activity ?? 0,
    videos,
  }
}

export function journalLayout(story: Story, order: number[]) {
  const paragraphs = story.intro
    .split(/\n+/)
    .map((t) => t.trim())
    .filter(Boolean)
  if (story.stops.length) paragraphs.push(story.stops.join(' → '))
  return [
    ...(paragraphs.length
      ? [
          {
            blockType: 'content',
            columns: [
              {
                size: 'full',
                richText: createLexicalContent(paragraphs.map((text) => createParagraphNode(text))),
              },
            ],
          },
        ]
      : []),
    ...(story.video ? [{ blockType: 'video', videoUrl: story.video, aspect: '16/9' }] : []),
    ...order.map((media) => ({ blockType: 'mediaBlock', media })),
  ]
}
