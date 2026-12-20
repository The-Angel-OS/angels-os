import {placeAudit} from './placeAudit'
import type {Payload} from 'payload'
import {getJsonSetting} from './SettingService'
import {pool} from './guardianTurn'
import {latest} from './guardianMaintenance'
import {modules} from './guardianSource'
import {prepare} from './guardianLedger'

export const shorts={path:modules[3],before:String.raw`youtube\.com\/embed\/`,after:String.raw`youtube\.com\/(?:embed|shorts)\/`}
export async function opportunity(){
  try{
    const result=await prepare(shorts)
    return {status:result.status,digest:result.digest,revision:result.revision}
  }catch{return {status:'unavailable'}}
}
export const scope={entityName:'ScheduledJobs',entityId:'global',tenantId:1}
export type Idea=Awaited<ReturnType<typeof opportunity>>
export async function briefing(payload:Payload){
  const db=pool(payload)
  const [maintenance,seo,idea,queue,publishing]=await Promise.all([
    latest(payload),getJsonSetting<{at:string;search:string;reports:{origin:string;advice:string[]}[]}>(payload,scope,'guardian-seo'),
    getJsonSetting<Idea>(payload,scope,'guardian-shorts'),
    db.query("SELECT count(*)::int AS pending FROM guardian_patch_reviews WHERE decision IS NULL"),
    db.query(`SELECT count(*) FILTER(WHERE _status='published' AND published_on>=now()-interval '7 days' AND published_on<=now())::int published,
      count(*) FILTER(WHERE _status='draft')::int drafts FROM posts WHERE tenant_id=1`)
  ])
  return {maintenance,seo,idea,places:await placeAudit(payload).catch(()=>null),pending:queue.rows[0].pending,publishing:publishing.rows[0],dashboard:'https://www.spacesangels.com/api/guardian/bridge'}
}

// Bin by evidence time in the operator's selected civil day. Never infer a route from a receipt.
export async function timeline(payload:Payload,user:number,date:string){
  const db=pool(payload)
  const [media,video]=await Promise.all([
    db.query(`WITH events AS (
      SELECT m.tenant_id,m.channel,m.space_id,m.created_at, m.content->'metadata' AS meta,
        CASE WHEN pg_input_is_valid(m.content->'metadata'->>'sourceTime','timestamptz')
        THEN (m.content->'metadata'->>'sourceTime')::timestamptz END AS stamp
      FROM messages m WHERE m.author_id=$1 AND m.content->'metadata'->>'autoRouted'='true'
      AND m.channel IN ('photos','screenshots','receipts'))
      SELECT tenant_id,channel,space_id,meta->>'kind' AS kind,
        count(*)::int AS count,count(stamp)::int AS timed,
        count(meta->'extracted'->>'odometerMiles')::int AS readings,
        count(meta->'extracted'->>'state')::int AS places,
        min(coalesce(stamp,created_at)) AS first,max(coalesce(stamp,created_at)) AS last
      FROM events WHERE (coalesce(stamp,created_at) AT TIME ZONE 'America/New_York')::date=$2::date
      GROUP BY 1,2,3,4 ORDER BY first LIMIT 60`,[user,date]),
    db.query(`SELECT p.slug,p.tenant_id,p.published_on, EXISTS(SELECT 1 FROM post_transcript_chunks c
      WHERE c.post_id=p.id AND c.tenant_id=p.tenant_id) transcripts
      FROM posts p WHERE p._status='published' AND p.access='public' AND p.source_type='youtube'
      AND p.published_on<=now() AND (p.published_on AT TIME ZONE 'America/New_York')::date=$1::date ORDER BY p.published_on LIMIT 40`,[date])
  ])
  return {media:media.rows,video:video.rows}
}
