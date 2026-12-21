import type { Payload, PayloadHandler } from 'payload'
import type { Pool, PoolClient } from 'pg'
import { verifyTarget, isSyncChannel } from './portalDirectory'

export const defaults = ['photos','receipts','screenshots'] as const
export function homeSlug(site:number, owner:number) {
  if (![site,owner].every(n=>Number.isSafeInteger(n)&&n>0&&n<=2147483647)) throw Error('Invalid sync identity')
  return 'my-nimue-'+site+'-'+owner
}

function db(payload:Payload):Pool {
  const adapter=payload.db as unknown as {pool?:Pool;drizzle?:{session?:{client?:Pool}}}
  const pool=adapter.pool ?? adapter.drizzle?.session?.client
  if(!pool?.connect) throw Error('Sync storage unavailable')
  return pool
}

// Both provisioning and the one-time history repair use the same transaction lock.
export async function ensureHome(tx:PoolClient,site:number,owner:number) {
  const slug=homeSlug(site,owner)
  await tx.query('select pg_advisory_xact_lock($1,$2)',[site,owner])
  const found=await tx.query('select id,visibility,is_system,is_main from spaces where tenant_id=$1 and slug=$2 for update',[site,slug])
  if(found.rows.length>1)throw Error('Ambiguous personal space')
  let home=found.rows[0]
  if(!home){
    home=(await tx.query(`insert into spaces(tenant_id,name,slug,generate_slug,visibility,is_main,is_system,enabled_applets)
      values ($1,'My Nimue',$2,false,'private',false,false,'["chat","files"]') returning id,visibility,is_system,is_main`,[site,slug])).rows[0]
    await tx.query(`insert into space_memberships(tenant_id,space_id,user_id,role,status,joined_at)
      values ($1,$2,$3,'space_admin','active',now())`,[site,home.id,owner])
  }
  const space=Number(home.id)
  const members=(await tx.query('select tenant_id,user_id,role,status from space_memberships where space_id=$1 for update',[space])).rows
  if(home.visibility!=='private'||home.is_main||home.is_system||members.length!==1||
     members[0].tenant_id!==site||members[0].user_id!==owner||members[0].role!=='space_admin'||members[0].status!=='active')
    throw Error('Personal space requires review')
  for(const name of defaults){
    const rows=(await tx.query('select tenant_id,type,source from channels where space_id=$1 and slug=$2',[space,name])).rows
    if(rows.length>1||rows.some(c=>c.tenant_id!==site||c.type!=='general'||c.source!=='native'))throw Error('Channel conflict')
    if(!rows.length)await tx.query(`insert into channels(tenant_id,space_id,name,slug,generate_slug,type,source,is_default)
      values($1,$2,$3,$4,false,'general','native',$5)`,[site,space,name[0].toUpperCase()+name.slice(1),name,name==='photos'])
  }
  return space
}

export async function lookupHome(payload:Payload,site:number,owner:number) {
  const {rows}=await db(payload).query(`select s.id, (s.visibility='private' and not s.is_main and not s.is_system
    and (select count(*) from space_memberships where space_id=s.id)=1
    and exists(select 1 from space_memberships m where m.space_id=s.id and m.user_id=$2 and m.tenant_id=$1
      and m.role='space_admin' and m.status='active')) as valid from spaces s where s.tenant_id=$1 and s.slug=$3`,
    [site,owner,homeSlug(site,owner)])
  if(rows.length>1 || (rows.length && !rows[0].valid))throw Error('Personal space requires review')
  return rows.length ? Number(rows[0].id) : null
}

export async function syncDestination(payload:Payload,site:number,owner:number,requested:number) {
  const home=await lookupHome(payload,site,owner)
  if(home && requested===home)return home
  // Only a verified legacy AI Bus ID may be upgraded. Never redirect an arbitrary space.
  const {rows}=await db(payload).query("select id from spaces where tenant_id=$1 and slug='ai-bus' and visibility='private'",[site])
  return rows.length===1 && rows[0].id===requested ? home ?? requested : null
}

export const personalSync:PayloadHandler=async req=>{
  const headers={'Cache-Control':'private, no-store'}
  if(!req.user || req.user.collection!=='users')return Response.json({error:'Sign in first'},{status:401,headers})
  const owner=Number(req.user.id)
  const body=await (req as Request).json().catch(()=>null)
  const site=Number(body?.tenantId)
  if(!await verifyTarget(req.payload,owner,site))return Response.json({error:'Choose a portal you own'},{status:403,headers})
  if(body?.action!=='prepare' && body?.action!=='preview')return Response.json({error:'Unknown action'},{status:400,headers})
  try{
    const pool=db(req.payload)
    let space=await lookupHome(req.payload,site,owner)
    if(body.action==='prepare'){
      const tx=await pool.connect()
      try{
        await tx.query('begin')
        space=await ensureHome(tx,site,owner)
        await tx.query('commit')
      }catch(e){await tx.query('rollback');throw e}finally{tx.release()}
    }
    if(!space)return Response.json({userId:owner,channels:[]},{headers})
    const {rows}=await pool.query(`select c.slug,c.name,count(m.id)::int as messages,
       count(distinct f.id)::int as originals,
       count(distinct f.id) filter(where f.created_by_id=$3)::int as owned
       from channels c left join messages m on m.channel_ref_id=c.id and m.space_id=c.space_id
       and m.tenant_id=$1 and m.author_id=$3 and m.status='active'
       left join media f on f.tenant_id=$1 and f.id::text=m.content->'metadata'->>'mediaId'
       where c.tenant_id=$1 and c.space_id=$2 and c.type='general' and c.source='native'
       group by c.id order by c.is_default desc,c.id`,[site,space,owner])
    const channels=rows.filter(c=>isSyncChannel(c.slug)).map(c=>({...c,spaceId:space,spaceName:'My Nimue'}))
    return Response.json({userId:owner,channels},{headers})
  }catch{return Response.json({error:'Review the private space and its membership before syncing.'},{status:409,headers})}
}
