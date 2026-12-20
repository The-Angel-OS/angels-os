import { createHash, randomUUID } from 'node:crypto'
import type { Payload } from 'payload'
import { ADMIN_ROLES,checkRole } from '../access/utilities'
import { signData, readSign, type SignData } from '../utilities/streetSignBlock'

type Input=Record<string,unknown>
type Variant=SignData & {weight:number; key:string}
export type Campaign={name:string; collection:'pages'|'posts'; slug:string; paused:boolean; starts:string|null; ends:string|null; variants:Variant[]}
export class CampaignError extends Error {}
function check(value:unknown,message:string): asserts value {
 if(!value) throw new CampaignError(message)
}
type Pool={query:(sql:string,params?:unknown[])=>Promise<{rows:Record<string,any>[]}>}
function pool(db:Payload){return (db.db as unknown as {pool:Pool}).pool}
function date(v:unknown) {
 if(v==null||v==='') return null
 check(typeof v==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v)),'Specify an ISO date with time zone.')
 return new Date(v).toISOString()
}
export function parseCampaign(input:Input):Campaign {
 const {name,collection,slug,paused,variants}=input
 check(typeof name==='string'&&name.trim()&&name.length<=90,'Enter a campaign name.')
 check((collection==='pages'||collection==='posts')&&typeof slug==='string'&&slug.length>0,'Specify the hosting page or post.')
 check(typeof paused==='boolean','Choose paused or active.')
 const starts=date(input.starts),ends=date(input.ends)
 check(!starts||!ends||starts<ends,'The end must be after the start.')
 check(Array.isArray(variants)&&variants.length>=1&&variants.length<=8,'Use one to eight variations.')
 const ads=variants.map(v=>{
  check(v && typeof v==='object','Invalid variation.')
  const {weight=1,key:ignored,...fields}=v
  check(Number.isInteger(weight)&&weight>=1&&weight<=20,'Use whole weights from 1 to 20.')
  let sign:SignData
  try{sign=signData(fields)}catch(e){throw new CampaignError(e instanceof Error?e.message:'Invalid variation.')}
  const key=createHash('sha256').update(JSON.stringify({...sign,paused:false})).digest('hex').slice(0,20)
  return {...sign,weight,key}
 })
 check(new Set(ads.map(v=>v.key)).size===ads.length,'Remove duplicate variations.')
 check(ads.some(v=>!v.paused)||paused,'Enable at least one variation.')
 return {name:name.trim(),collection,slug,paused,starts,ends,variants:ads}
}
export function state(c:Campaign,now=Date.now()){
 return c.paused?'Paused':c.starts&&Date.parse(c.starts)>now?'Scheduled':c.ends&&Date.parse(c.ends)<=now?'Ended':'Active'
}
export function pick(c:Campaign,turn:number){
 const enabled=c.variants.filter(v=>!v.paused)
 if(!enabled.length||state(c)!=='Active')return null
 let n=turn%enabled.reduce((sum,v)=>sum+v.weight,0)
 for(const v of enabled){if(n<v.weight)return v;n-=v.weight}
 return null
}

export async function serve(db:Payload,tenant:number,input:Input){
 const sql=pool(db)
 if(input.action==='draw'){
  const id=input.placement
  check(typeof id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(id),'Invalid placement.')
  const row=(await sql.query('UPDATE angel_campaigns.placements SET turn=turn+1 WHERE tenant=$1 AND placement=$2 RETURNING config,turn-1 AS ticket',[tenant,id])).rows[0]
  if(!row)return {fallback:true}
  const ad=pick(row.config,Number(row.ticket))
  if(!ad)return {hidden:true}
  const token=randomUUID()
  await sql.query('INSERT INTO angel_campaigns.receipts(token,tenant,placement,creative,title) VALUES($1,$2,$3,$4,$5)',[token,tenant,id,ad.key,ad.title])
  if(Number(row.ticket)%40===0)await sql.query('DELETE FROM angel_campaigns.receipts WHERE token IN (SELECT token FROM angel_campaigns.receipts WHERE expires<now() LIMIT 500)')
  const {key,weight,...sign}=ad
  return {sign,token}
 }
 const click=input.action==='click'
 check((click||input.action==='view')&&typeof input.token==='string'&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(input.token),'Invalid event.')
 // Lock the receipt first so simultaneous view and click count exactly one impression.
 await sql.query(`WITH locked AS (
   SELECT * FROM angel_campaigns.receipts WHERE tenant=$1 AND token=$2 AND expires>now() FOR UPDATE
 ), hit AS (
   UPDATE angel_campaigns.receipts r SET seen=true,clicked=r.clicked OR $3::boolean FROM locked l
   WHERE r.token=l.token AND (CASE WHEN $3::boolean THEN NOT l.clicked ELSE NOT l.seen END)
   RETURNING l.tenant,l.placement,l.creative,l.title,l.seen
 )
 INSERT INTO angel_campaigns.daily AS d(tenant,placement,creative,day,title,views,clicks)
 SELECT tenant,placement,creative,(now() AT TIME ZONE 'UTC')::date,title,CASE WHEN seen THEN 0 ELSE 1 END,CASE WHEN $3 THEN 1 ELSE 0 END FROM hit
 ON CONFLICT(tenant,placement,creative,day) DO UPDATE SET views=d.views+excluded.views,clicks=d.clicks+excluded.clicks`,[tenant,input.token,click])
 return {ok:true}
}

export async function manageCampaign(db:Payload,tenant:number,userId:number,input:Input){
 check(tenant&&userId,'Sign in as a portal manager.')
 const user=await db.findByID({collection:'users',id:userId,depth:0})
 const admin=checkRole(ADMIN_ROLES,user)
 if(!admin){
  const membership=await db.find({collection:'tenant-memberships',depth:0,limit:1,where:{and:[
   {user:{equals:userId}},{tenant:{equals:tenant}},{status:{equals:'active'}},{role:{in:['tenant_admin','tenant_manager']}}
  ]}})
  check(membership.docs.length,'Portal manager access required.')
 }
 const sql=pool(db)
 const {action,placement,revision}=input
 if(action==='report'){
  const days=Number(input.days??30)
  check(Number.isInteger(days)&&days>=1&&days<=365,'Choose 1 to 365 days.')
  const all=input.all===true
  check(!all||admin,'Only platform administrators can combine portals.')
  const campaigns=(await sql.query(`SELECT tenant,placement,revision,config,updated_at FROM angel_campaigns.placements WHERE ($1 OR tenant=$2) ORDER BY tenant,placement`,[all,tenant])).rows
  const counts=(await sql.query(`SELECT tenant,placement,creative,max(title) AS title,sum(views)::int AS views,sum(clicks)::int AS clicks
   FROM angel_campaigns.daily WHERE ($1 OR tenant=$2) AND day >= (now() AT TIME ZONE 'UTC')::date-($3::int-1)
   GROUP BY tenant,placement,creative`,[all,tenant,days])).rows
  const portals=campaigns.length?(await db.find({collection:'tenants',depth:0,limit:campaigns.length,where:{id:{in:campaigns.map(c=>c.tenant)}},select:{name:true}})).docs:[]
  return {tenant,admin,days,all,campaigns:campaigns.map(c=>{
   const metrics=counts.filter(r=>r.tenant===c.tenant&&r.placement===c.placement)
   const views=metrics.reduce((n,r)=>n+r.views,0),clicks=metrics.reduce((n,r)=>n+r.clicks,0)
   return {...c,portal:portals.find(t=>t.id===c.tenant)?.name,state:state(c.config),metrics,views,clicks,ctr:views?100*clicks/views:null}
  })}
 }
 if(action==='discover'){
  const collection=input.collection,slug=input.slug
  check((collection==='pages'||collection==='posts')&&typeof slug==='string','Choose page or post and its slug.')
  const docs=await db.find({collection,limit:2,depth:0,draft:false,where:{tenant:{equals:tenant},slug:{equals:slug},_status:{equals:'published'}}})
  check(docs.docs.length===1,'Choose a published document on this portal.')
  return {signs:(docs.docs[0].layout||[]).flatMap(row=>{
    const data=readSign(row as unknown as Input)
    return data&&row.id&&!data.paused?[{placement:row.id,sign:data}]:[]
  })}
 }
 check(typeof placement==='string'&&placement.length>0&&Number.isInteger(revision),'Inspect the current placement and revision first.')
 check(!input.all,'Write to the current portal only.')
 const existing=(await sql.query('SELECT config,revision FROM angel_campaigns.placements WHERE tenant=$1 AND placement=$2',[tenant,placement])).rows[0]
 check((existing?.revision??0)===revision,'Campaign changed. Refresh before saving.')
 check(action==='save'||(existing&&(action==='pause'||action==='resume')),'Unknown campaign action.')
 const raw=action==='save'?input.config:{paused:action==='pause'}
 check(raw&&typeof raw==='object'&&!Array.isArray(raw),'Provide campaign settings.')
 const config=parseCampaign({...existing?.config,...raw})
 if(!existing||!config.paused){
  const {collection,slug}=config
  const docs=await db.find({collection,limit:2,depth:0,draft:false,where:{tenant:{equals:tenant},slug:{equals:slug},_status:{equals:'published'}}})
  const row=docs.docs[0]?.layout?.find(b=>b.id===placement)
  const sign=row&&readSign(row as unknown as Input)
  check(docs.docs.length===1&&sign&&!sign.paused,'Choose an enabled Street Sign on this portal.')
 }
 const saved=existing?await sql.query(`UPDATE angel_campaigns.placements SET config=$3,updated_by=$4,updated_at=now(),revision=revision+1,turn=0 WHERE tenant=$1 AND placement=$2 AND revision=$5 RETURNING revision`,[tenant,placement,config,userId,revision]):
 await sql.query(`INSERT INTO angel_campaigns.placements(tenant,placement,config,updated_by) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING revision`,[tenant,placement,config,userId])
 check(saved.rows.length,'Another editor saved first. Reload.')
 return {placement,revision:saved.rows[0].revision,state:state(config),config}
}

