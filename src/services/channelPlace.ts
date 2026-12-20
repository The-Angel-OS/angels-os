import type {PayloadHandler} from 'payload'
import {pool} from './guardianTurn'
import {authorized} from './guardianReview'

type DB=ReturnType<typeof pool>
type Scope={id:number;space:number;tenant:number;slug:string;user:number;domain:string}
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const reply=(data:unknown,status=200)=>Response.json(data,{status,headers})
const denied=()=>reply({error:'This place is unavailable.'},403)
const kinds=['posts','pages','products']
export const groups=['All','Gallery','Documents','Screenshots','Receipts','Video','Similar','Inventory']
export function dayOK(day:string){
  return !day||(/^20\d\d-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().startsWith(day))
}
export function localReference(raw:string,domain:string){
  if(!domain||!raw||raw.length>512)return null
  try{
    const url=new URL(raw,'https://'+domain)
    if(url.protocol!=='https:'||url.host!==domain||url.username||url.password)return null
    const match=/^\/(?:(posts|products)\/)?([a-z0-9][a-z0-9_-]*)\/?$/i.exec(url.pathname)
    if(!match)return url.pathname==='/'?'pages/home':null
    return (match[1]||'pages')+'/'+match[2]
  }catch{return null}
}
const args=(p:Scope)=>[p.id,p.space,p.tenant,p.slug,p.user]
const boundary=`m.channel_ref_id=$1 AND m.space_id=$2 AND m.tenant_id=$3 AND m.channel=$4
  AND m.status='active' AND (m.visibility IN ('tenant','network') OR m.author_id=$5)`
const files=`WITH visible AS (
  SELECT DISTINCT ON (f.id) f.id,f.filename,f.alt,f.mime_type,f.filesize,f.width,f.height,m.created_at,m.id AS message_id,
    CASE WHEN m.author_id=$5 AND m.content->'metadata'->>'autoRouted'='true' THEN m.content->'metadata' END AS hint,
    i.media_id IS NOT NULL saved
  FROM messages m JOIN messages_attachments a ON a._parent_id=m.id
  JOIN media f ON f.id=a.media_id AND f.tenant_id=$3
  LEFT JOIN place_inventory i ON i.media_id=f.id AND i.user_id=$5 AND i.channel_id=$1 AND i.tenant_id=$3
  WHERE ${boundary} ORDER BY f.id,m.created_at DESC,m.id DESC
), classified AS (
 SELECT v.*,
  CASE WHEN filesize>0 AND width>0 AND height>0 THEN
    min(v.id) OVER (PARTITION BY mime_type,filesize,width,height) END AS family,
  CASE WHEN filesize>0 AND width>0 AND height>0 THEN
    count(*) OVER (PARTITION BY mime_type,filesize,width,height) ELSE 1 END AS copies,
  ARRAY(SELECT DISTINCT lower(trim(t)) FROM media_meta mm
    CROSS JOIN LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(mm.tags)='array' THEN mm.tags ELSE '[]'::jsonb END) AS t
    WHERE mm.media_id=v.id AND mm.tenant_id=$3 AND mm.status='complete'
      AND length(trim(t)) BETWEEN 2 AND 40 AND t !~ '[@/<>{}]' ORDER BY 1 LIMIT 10) tags,
  CASE WHEN hint->>'sourceKind'='screenshot' OR hint->>'kind'='screenshot' OR filename ~* '^screen[ _-]?shot' THEN 'Screenshots'
    WHEN hint->>'kind' IN ('receipt','fuel_pump','odometer','cdl_doc') OR filename ~* '^receipt' THEN 'Receipts'
    WHEN mime_type LIKE 'image/%' THEN 'Gallery' WHEN mime_type LIKE 'video/%' THEN 'Video' ELSE 'Documents' END AS category,
  CASE WHEN (hint->>'sourceTime') ~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9:.]+Z$' AND pg_input_is_valid(hint->>'sourceTime','timestamptz')
    THEN (hint->>'sourceTime')::timestamptz END AS device_time
 FROM visible v
)`
export async function browse(db:DB,p:Scope,group:string,day:string,q:string,page:number){
 const {rows}=await db.query(files+`, filtered AS (
  SELECT c.id,filename,alt,mime_type,message_id,category,saved,device_time,created_at,tags,copies,family,
    coalesce(device_time,created_at) AS event_time,
    left(hint->'extracted'->>'state',32) AS region,
    CASE WHEN (hint->'extracted'->>'odometerMiles') ~ '^[0-9]{1,8}$' THEN hint->'extracted'->>'odometerMiles' END AS miles,
    CASE WHEN hint IS NOT NULL THEN left(hint->>'kind',30) END AS device_kind
  FROM classified c
  WHERE ($6='All' OR category=$6 OR ($6='Similar' AND copies>1) OR ($6='Inventory' AND saved) OR ($6='Gallery' AND mime_type LIKE 'image/%'))
  AND ($7::date IS NULL OR (coalesce(device_time,created_at) AT TIME ZONE 'America/New_York')::date=$7::date)
  AND ($8='' OR strpos(lower(concat_ws(' ',filename,alt,category,hint->>'kind')),lower($8))>0
    OR strpos(array_to_string(tags,' '),lower($8))>0)
 )
 SELECT (SELECT count(*)::int FROM filtered) AS total,
   (SELECT json_agg(t) FROM (SELECT tag,count(*)::int n FROM classified,unnest(tags) tag
     GROUP BY tag ORDER BY n DESC,tag LIMIT 12) t) AS topics,
   (SELECT count(*)::int FROM classified WHERE copies>1) AS similar,
   (SELECT count(*)::int FROM classified WHERE saved) AS collected,
   (SELECT count(*)::int FROM classified) AS available,
   (SELECT count(*)::int FROM classified WHERE device_time IS NULL) AS undated,
   (SELECT json_agg(f) FROM (SELECT * FROM filtered ORDER BY CASE WHEN $6='Similar' THEN family END,event_time DESC,id DESC LIMIT 24 OFFSET $9) f) AS items`,
  [...args(p),group,day||null,q,(page-1)*24])
 return rows[0]
}

const published=`SELECT 'posts' kind,id,slug,title,published_on stamp FROM posts WHERE tenant_id=$1 AND _status='published'
 AND access='public' AND published_on<=now()
 UNION ALL SELECT 'pages',id,slug,title,updated_at FROM pages WHERE tenant_id=$1 AND _status='published'
 AND access='public' AND (published_on IS NULL OR published_on<=now())
 UNION ALL SELECT 'products',id,slug,title,updated_at FROM products WHERE tenant_id=$1 AND _status='published' AND deleted_at IS NULL`

export async function publications(db:DB,p:Scope,kind:string,query:string,discover:boolean){
 const refs=new Set<string>()
 if(p.slug.startsWith('page:')){
   const key=localReference(p.slug.slice(5),p.domain)
   if(key)refs.add(key)
 }
 const {rows}=await db.query(`SELECT left(m.content->>'text',4000) body FROM messages m WHERE ${boundary}
   AND m.content->>'text' LIKE '%/%' ORDER BY m.id DESC LIMIT 250`,args(p))
 for(const r of rows){
   for(const link of r.body.match(/https:\/\/[^\s<>"')\]]+|(?:^|\s)\/[a-z0-9_/-]+/gi)||[]){
     const key=localReference(link.trim().replace(/[.,!]+$/,''),p.domain)
     if(key)refs.add(key)
   }
 }
 const result=await db.query(`WITH published AS (${published})
 SELECT d.id,d.title,d.slug,d.kind,d.stamp,l.channel_id IS NOT NULL pinned,
 (d.kind||'/'||d.slug)=ANY($4::text[]) shared
 FROM published d LEFT JOIN place_links l ON l.tenant_id=$1 AND l.channel_id=$2 AND l.target_id=d.id AND l.kind=d.kind
 WHERE d.kind=$3 AND ($5 OR l.channel_id IS NOT NULL OR (d.kind||'/'||d.slug)=ANY($4::text[]))
 AND d.slug ~ '^[a-zA-Z0-9][a-zA-Z0-9_-]*$' AND strpos(lower(concat_ws(' ',d.title,d.slug)),lower($6))>0
 ORDER BY pinned DESC,d.stamp DESC,d.id DESC LIMIT 48`,[p.tenant,p.id,kind,[...refs],discover,query])
 return result.rows.map(r=>({...r,url:'https://'+p.domain+'/'+(kind==='pages'?(r.slug==='home'?'':r.slug):kind+'/'+r.slug)}))
}
export async function change(db:DB,p:Scope,action:string,kind:string,target:number,manage:boolean){
 if(!Number.isSafeInteger(target)||target<1)return false
 if(action==='collect'||action==='release'){
   const result=action==='collect'
     ?await db.query(files+` INSERT INTO place_inventory(user_id,channel_id,tenant_id,media_id)
       SELECT $5,$1,$3,id FROM visible WHERE id=$6 ON CONFLICT DO NOTHING RETURNING media_id`,[...args(p),target])
     :await db.query('DELETE FROM place_inventory WHERE user_id=$1 AND channel_id=$2 AND tenant_id=$3 AND media_id=$4 RETURNING media_id',[p.user,p.id,p.tenant,target])
   return result.rows.length>0
 }
 if(!manage||!kinds.includes(kind)||!['pin','unpin'].includes(action))return false
 const result=action==='pin'
   ?await db.query(`WITH published AS (${published}) INSERT INTO place_links(tenant_id,channel_id,kind,target_id,added_by)
     SELECT $1,$2,kind,id,$5 FROM published WHERE kind=$3 AND id=$4 ON CONFLICT DO NOTHING RETURNING target_id`,[p.tenant,p.id,kind,target,p.user])
   :await db.query('DELETE FROM place_links WHERE tenant_id=$1 AND channel_id=$2 AND kind=$3 AND target_id=$4 RETURNING target_id',[p.tenant,p.id,kind,target])
 return result.rows.length>0
}

export const placeHandler:PayloadHandler=async req=>{
 try{
  const u=req.user
  if(u?.collection!=='users')return denied()
  const url=new URL(req.url!,'https://localhost')
  const sp=url.searchParams,id=Number(sp.get('id')),space=Number(sp.get('space'))
  if(![id,space].every(v=>Number.isSafeInteger(v)&&v>0))return denied()
  const visible=await req.payload.find({collection:'channels',req,user:u,overrideAccess:false,depth:0,limit:1,
    where:{and:[{id:{equals:id}},{space:{equals:space}}]}})
  const channel=visible.docs[0]
  if(!channel||channel.type==='dm'||!channel.slug||channel.slug.startsWith('dm-'))return denied()
  const db=pool(req.payload)
  const {rows}=await db.query(`SELECT t.id,t.domain,t.name,s.name space FROM channels c JOIN spaces s ON s.id=c.space_id AND s.tenant_id=c.tenant_id
   JOIN tenants t ON t.id=c.tenant_id WHERE c.id=$1 AND c.space_id=$2 AND c.slug=$3 AND c.type<>'dm'`,[id,space,channel.slug])
  const site=rows[0]
  if(!site||!site.domain||!/^[a-z0-9.-]+$/i.test(site.domain))return denied()
  const p={id,space,tenant:site.id,user:u.id,slug:channel.slug,domain:site.domain}
  const manage=!!u.roles?.includes('super_admin') && await authorized(req.payload,{userId:u.id,roles:u.roles})
  if(req.method==='POST'){
    const origin=req.headers.get('origin')
    if(!origin||new URL(origin).host!==req.headers.get('host')||req.headers.get('sec-fetch-site')!=='same-origin'||
      req.headers.get('content-type')!=='application/json'||!req.json)return denied()
    const input=req.data?.action?req.data:await req.json()
    const {action,kind,target}=input as any
    return await change(db,p,action,kind,Number(target),manage)?reply({ok:true}):reply({error:'Refresh this place and check permissions.'},409)
  }
  const kind=sp.get('kind')||'All',day=sp.get('day')||'',q=(sp.get('q')||'').trim().slice(0,100),page=Number(sp.get('page')||1)
  if(!dayOK(day)||!Number.isInteger(page)||page<1||page>100000)return denied()
  const info={portal:site.name,space:site.space,name:channel.name,manage}
  if(kinds.includes(kind))return reply({...info,items:await publications(db,p,kind,q,manage&&sp.get('catalog')==='1')})
  if(!groups.includes(kind))return denied()
  const result=await browse(db,p,kind,day,q,page)
  const raw:any[]=result.items||[]
  const docs=raw.length?(await req.payload.find({collection:'media',req,user:u,overrideAccess:false,depth:0,limit:24,where:{and:[{tenant:{equals:p.tenant}},{id:{in:raw.map(x=>x.id)}}]}})).docs:[]
  const items=raw.flatMap(r=>{
    const media=docs.find(m=>m.id===r.id)
    if(!media?.url)return []
    const safe=(v:string)=>{try{const x=new URL(v,'https://'+site.domain);return x.protocol==='https:'?x.href:''}catch{return ''}}
    const href=safe(media.url)
    return href?[{...r,url:href,thumb:safe(media.sizes?.thumbnail?.url||media.url)}]:[]
  })
  const quests=(await db.query(`SELECT id,title FROM quests WHERE tenant_id=$1 AND status IN ('active','posted')
    AND metadata->>'channelId'=$2 AND (requirements_expires_at IS NULL OR requirements_expires_at>now()) LIMIT 10`,[p.tenant,String(p.id)])).rows
  return reply({...info,...result,items,quests})
 }catch{return reply({error:'Place could not load. Try again.'},503)}
}
