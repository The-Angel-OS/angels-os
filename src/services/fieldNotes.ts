import type {Payload,PayloadHandler} from 'payload'
import {getJsonSetting,setJsonSetting} from './SettingService'
import {pool} from './guardianTurn'
import {recap} from './researchDesk'

const scope={tenantId:1,entityName:'GuardianResearch',entityId:'editor'}
type Entry={day:string;createdAt?:string;mlb:number;uap:number|null;video:string;motif:string;other:string|null}
type Candidate={id:number;video_url:string;motif:string}
export function promptFor(motif:string){
 const sky=['star chart','constellation','astronomy','planetarium'].includes(motif)
 const optics=['observatory','observatories','telescope'].includes(motif)
 if(sky)return 'The archivist has a chart with no date. Can the crew use the positions of three stars to identify the night it depicts?'
 if(optics)return 'The abandoned instrument still points at one patch of sky. What would an observer have seen from here a century ago?'
 return 'Two crews recorded the same '+motif+' at different times. Check the clocks and viewing positions before deciding which log to trust.'
}
const key='field-notes'
const recent=(payload:Payload)=>getJsonSetting<Entry[]>(payload,scope,key,[])
export const fieldSQL=String.raw`WITH candidates AS (
 SELECT c.id,c.post_id,p.slug,c.start_sec,c.video_url,p.title,
  (regexp_match(lower(c.content),'\m(observatory|observatories|telescope|eclipse|moonlight|moon|lunar|crater|astronomy|meteor|satellite|constellation|star chart|planetarium|solar|orbit|astronomical)\M'))[1] motif
 FROM post_transcript_chunks c JOIN posts p ON p.id=c.post_id AND p.tenant_id=c.tenant_id
 WHERE p.tenant_id=45 AND p.access='public' AND p._status='published' AND p.source_type='youtube' AND p.published_on<=now()
 AND c.chunk_kind='transcript' AND c.start_sec>=0 AND c.embedding IS NOT NULL AND length(c.content)>100
 AND c.video_url ~ '^https://www.youtube.com/watch[?]v=[a-zA-Z0-9_-]{11}$'
), ranked AS (
 SELECT *,count(*) OVER(PARTITION BY motif) frequency FROM candidates WHERE motif IS NOT NULL
)
SELECT id,post_id,slug,start_sec,video_url,title,motif,frequency FROM ranked ORDER BY frequency,id`

export function choose(rows:Candidate[],history:Entry[]){
 const used=new Set(history.map(e=>e.video))
 const topics=new Set(history.slice(0,7).map(e=>e.motif))
 return rows.find(r=>!used.has(r.video_url)&&!topics.has(r.motif))
}

export const matchSQL=`SELECT a.id, a.video_url,1-(a.embedding <=> b.embedding) AS score
 FROM post_transcript_chunks a JOIN posts p ON p.id=a.post_id AND p.tenant_id=a.tenant_id
 JOIN post_transcript_chunks b ON b.id=$1 AND b.tenant_id=45
 WHERE p.tenant_id=46 AND p.access='public' AND p._status='published' AND p.published_on<=now()
 AND p.source_type='youtube' AND a.chunk_kind='clip_summary' AND a.embedding IS NOT NULL
 AND p.video_meta->>'videoId'=ANY($2::text[]) AND strpos(lower(a.content),$3)>0 AND a.start_sec>=0
 AND a.video_url='https://www.youtube.com/watch?v='||(p.video_meta->>'videoId')
 AND EXISTS(SELECT FROM post_transcript_chunks t WHERE t.tenant_id=46 AND t.post_id=p.id
  AND t.chunk_kind='transcript' AND t.start_sec<a.end_sec AND t.end_sec>a.start_sec)
 ORDER BY score DESC NULLS LAST,a.id LIMIT 1`

export async function collectFieldNote(payload:Payload){
 const day=new Date().toISOString().slice(0,10)
 const history=await recent(payload)||[]
 if(history.some(e=>e.day===day))return
 const db=pool(payload)
 const source=choose((await db.query(fieldSQL)).rows as Candidate[],history)
 if(!source)return
 const desk=await recap(payload)
 const ids=desk.picks.map(p=>p.watch.split('v=')[1].slice(0,11))
   .filter(id=>!history.some(e=>e.other?.endsWith('='+id)))
 const pair=ids.length?(await db.query(matchSQL,[source.id,ids,source.motif])).rows[0]:null
 const match=pair?.score>=0.62?pair:null
 const entry:Entry={day,createdAt:new Date().toISOString(),mlb:source.id,video:source.video_url,motif:source.motif,uap:match?.id??null,other:match?.video_url??null}
 await setJsonSetting(payload,scope,key,[entry,...history].slice(0,90),{isPrivate:true})
}

export const sourceSQL=`SELECT c.id,p.tenant_id,p.slug,p.title,c.video_url,c.start_sec FROM post_transcript_chunks c
 JOIN posts p ON p.id=c.post_id AND p.tenant_id=c.tenant_id
 WHERE c.id=ANY($1::int[]) AND p.access='public' AND p._status='published' AND p.published_on<=now()
 AND p.source_type='youtube' AND c.start_sec>=0 AND ((p.tenant_id=45 AND c.chunk_kind='transcript') OR
 (p.tenant_id=46 AND c.chunk_kind='clip_summary'))`
export async function fieldNotes(payload:Payload){
 const history=(await recent(payload)||[]).slice(0,14)
 const {rows}=await pool(payload).query(sourceSQL,[history.flatMap(e=>[e.mlb,e.uap]).filter(Boolean)])
 function link(id:number|null,tenant:number,video:string|null){
   const r=rows.find(x=>x.id===id&&x.tenant_id===tenant&&x.video_url===video)
   if(!r||!/^https:\/\/www\.youtube\.com\/watch\?v=[\w-]{11}$/.test(r.video_url))return null
   return {portal:tenant===45?'MLB':'UAP',title:r.title,watch:r.video_url+'&t='+Math.floor(r.start_sec)+'s',
    source:'https://'+(tenant===45?'mlb':'uap')+'.spacesangels.com/posts/'+encodeURIComponent(r.slug)}
 }
 return history.flatMap(e=>{
   const primary=link(e.mlb,45,e.video)
   if(!primary)return []
   return [{day:e.day,createdAt:e.createdAt,motif:e.motif,primary,comparison:link(e.uap,46,e.other),
     question:'Which dated photograph, chart or observation could independently test the reference to “'+e.motif+'”?'}]
 })
}
const escape=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export const fieldHandler:PayloadHandler=async req=>{
 const host=req.headers.get('host')||''
 if(!['www','uap','mlb','hauntedmoon'].some(x=>host===x+'.spacesangels.com'))return new Response(null,{status:404})
 const notes=await fieldNotes(req.payload)
 const headers={'Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"}
 if(new URL(req.url!).searchParams.get('format')==='json')return Response.json({notes},{headers})
 return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>Field notes · The Angel OS</title><style>body{background:#0b1727;color:#eaf1fa;font:17px/1.55 system-ui;max-width:43rem;padding:6vw;margin:auto}h1{font:3rem Georgia}a,small{color:#8de6cf}article{padding:1.4em 0;border-top:1px solid #435269}h2{font:2rem Georgia;color:#ffd58e;margin:.4em 0}p{overflow-wrap:anywhere}</style>
 <a href="/">← Portal home</a><h1>Field notes</h1>
 <p>One trail through the My Lunch Break archive. Related UAP clips offer comparisons. Similar language alone cannot corroborate a claim.</p>
 ${notes.map(n=>`<article><small>${n.day} · RESEARCH QUESTION</small><h2>${escape(n.motif)}</h2><p>${escape(n.question)}</p>
 ${[n.primary,n.comparison].map(s=>s?`<p><a href="${escape(s.source)}">${s.portal} · ${escape(s.title)}</a><br><a href="${escape(s.watch)}">Play from the reference ↗</a></p>`:'').join('')}</article>`).join('')||'<p>No eligible sources yet.</p>'}
 <a href="https://uap.spacesangels.com/api/guardian/research">Explore UAP investigations</a></html>`,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}})
}

// Only public signals. Do not infer that the agent is online from a cached response.
import {listings} from './storeShelf'
export const pulse:PayloadHandler=async req=>{
 const host=req.headers.get('host')||''
 if(!/^(?:[a-z0-9-]+\.)?spacesangels\.com$/.test(host))return new Response(null,{status:404})
 const {rows}=await pool(req.payload).query(`SELECT t.id,t.name,p.title,p.slug,p.published_on FROM tenants t LEFT JOIN LATERAL (
   SELECT title,slug,published_on FROM posts WHERE tenant_id=t.id AND _status='published'
    AND access='public' AND published_on<=now() ORDER BY published_on DESC,id DESC LIMIT 1
 ) p ON true WHERE t.domain=$1 LIMIT 1`,[host==='spacesangels.com'?'www.spacesangels.com':host])
 const portal=rows[0]
 if(!portal)return new Response(null,{status:404})
 if(new URL(req.url||'', 'https://localhost').searchParams.get('view')==='shop'){
   const products=await listings(req.payload,portal.id)
   return Response.json({products},{headers:{'Cache-Control':'no-store','Access-Control-Allow-Origin':'*'}})
 }
 if(new URL(req.url||'', 'https://localhost').searchParams.get('view')==='network'){
   const domains=['www','clearwater-cruisin','mlb','hauntedmoon','uap'].map(n=>n+'.spacesangels.com')
   const feed=await pool(req.payload).query(`SELECT t.domain AS host,t.name AS portal,p.slug,p.title,
     to_char(p.published_on AT TIME ZONE 'UTC','YYYY-MM-DD') AS day
     FROM tenants t CROSS JOIN LATERAL (
       SELECT title,slug,published_on FROM posts WHERE tenant_id=t.id AND _status='published'
       AND access='public' AND published_on<=now() AND slug IS NOT NULL
       ORDER BY published_on DESC,id DESC LIMIT 1
     ) p WHERE t.domain=ANY($1::text[]) AND t.domain<>$2 ORDER BY p.published_on DESC LIMIT 4`,
     [domains,host==='spacesangels.com'?'www.spacesangels.com':host])
   return Response.json({stories:feed.rows},{headers:{'Cache-Control':'public, max-age=60'}})
 }
 const note=['www','mlb','uap','hauntedmoon'].some(x=>host===x+'.spacesangels.com')?(await fieldNotes(req.payload).catch(()=>[]))[0]:null
 return Response.json({portal:portal.name,checked:new Date().toISOString(),
   latest:portal.slug?{title:portal.title,day:new Date(portal.published_on).toISOString().slice(0,10),slug:portal.slug}:null,
   lead:note?{day:note.day,motif:note.motif}:null},{headers:{'Cache-Control':'no-store'}})
}
