import type {Payload} from 'payload'
import {pool} from './guardianTurn'
import {fieldNotes} from './fieldNotes'
import {recap} from './researchDesk'

export function cadence(value:string|null){
 if(value==='daily')return 1
 if(value==='weekly')return 7
 if(value==='off')return 0
 throw Error('Unknown schedule')
}
export async function schedule(payload:Payload,owner:number,form:URLSearchParams){
 const value=form.get('frequency')
 if(!['off','daily','weekly'].includes(value||''))return false
 const {rows}=await pool(payload).query(`UPDATE guardian_cases SET frequency=$3,
 next_check=CASE WHEN $3::int=0 THEN NULL ELSE now() END
 WHERE owner_id=$1 AND day=$2 AND state<>'closed' RETURNING day`,[owner,form.get('day'),cadence(value)])
 return rows.length===1
}

// Store references only. Re-check publication status when presenting a lead.
export const scanSQL=`WITH due AS (
 SELECT owner_id,day,source,frequency FROM guardian_cases
 WHERE frequency>0 AND next_check<=now() AND state<>'closed'
 ORDER BY next_check LIMIT 30 FOR UPDATE SKIP LOCKED
), matches AS (
 SELECT d.*,m.id AS clip FROM due d LEFT JOIN LATERAL (
 SELECT c.id FROM post_transcript_chunks c JOIN posts p ON p.id=c.post_id AND p.tenant_id=c.tenant_id
 JOIN post_transcript_chunks a ON a.tenant_id=45 AND a.video_url=split_part(d.source,'&',1)
 AND floor(a.start_sec)::int=substring(d.source from '&t=([0-9]+)s')::int
 JOIN posts original ON original.id=a.post_id AND original.tenant_id=45
 WHERE original.access='public' AND original._status='published' AND original.published_on<=now()
 AND a.chunk_kind='transcript' AND a.embedding IS NOT NULL AND c.embedding IS NOT NULL
 AND c.start_sec>=0 AND c.video_url<>a.video_url AND c.video_url ~ '^https://www[.]youtube[.]com/watch[?]v=[a-zA-Z0-9_-]{11}$'
 AND p._status='published' AND p.access='public' AND p.published_on<=now() AND p.source_type='youtube'
 AND ((c.tenant_id=45 AND c.chunk_kind='transcript') OR
 (c.tenant_id=46 AND c.chunk_kind='clip_summary' AND c.video_url=ANY($1::text[])))
 AND NOT EXISTS(SELECT FROM guardian_findings f WHERE f.owner_id=d.owner_id AND f.day=d.day AND f.video=c.video_url)
 AND (c.embedding <=> a.embedding)<=0.38
 ORDER BY c.embedding <=> a.embedding,c.id LIMIT 1
 ) m ON true
), advanced AS (
 UPDATE guardian_cases g SET checked_at=now(),next_check=now()+d.frequency*interval '1 day'
 FROM matches d WHERE g.owner_id=d.owner_id AND g.day=d.day RETURNING g.owner_id,g.day,d.clip
)
INSERT INTO guardian_findings(owner_id,day,clip,video)
 SELECT a.owner_id,a.day,a.clip,c.video_url FROM advanced a JOIN post_transcript_chunks c ON c.id=a.clip
 ON CONFLICT DO NOTHING RETURNING clip`

export async function scan(payload:Payload){
 const picks=(await recap(payload)).picks
 return (await pool(payload).query(scanSQL,[picks.map(p=>p.watch.split('&')[0])])).rows.length
}

export async function roundup(payload:Payload){
 const [notes,desk]=await Promise.all([fieldNotes(payload),recap(payload)])
 return {field:notes.slice(0,3),favorites:desk.picks.slice(0,3).map(({watch,topic,question,novelty})=>({watch,topic,question,novelty})),checked:desk.asOf}
}
export const findingsSQL=`SELECT f.day,f.clip,p.title,p.tenant_id,p.video_meta->>'channelId' publisher,
 seed.publisher origin_publisher, left(seed.content,3000) original,left(c.content,3000) excerpt,
 1-(c.embedding <=> seed.embedding) similarity,f.video||'&t='||floor(c.start_sec)::int||'s' AS watch,f.found_at
 FROM guardian_findings f JOIN post_transcript_chunks c ON c.id=f.clip AND c.video_url=f.video
 JOIN posts p ON p.id=c.post_id AND p.tenant_id=c.tenant_id JOIN guardian_cases g ON g.owner_id=f.owner_id AND g.day=f.day
 LEFT JOIN LATERAL (
 SELECT a.content,a.embedding,op.video_meta->>'channelId' publisher
 FROM post_transcript_chunks a JOIN posts op ON op.id=a.post_id AND op.tenant_id=45
 WHERE a.tenant_id=45 AND a.chunk_kind='transcript' AND a.video_url=split_part(g.source,'&',1)
 AND floor(a.start_sec)::int=substring(g.source from '&t=([0-9]+)s')::int
 AND op._status='published' AND op.access='public' AND op.published_on<=now() ORDER BY a.id LIMIT 1
 ) seed ON true
 WHERE f.owner_id=$1 AND g.state<>'closed' AND p.tenant_id IN (45,46)
 AND p.access='public' AND p._status='published' AND p.published_on<=now() AND p.source_type='youtube'
 ORDER BY f.found_at DESC LIMIT 40`
