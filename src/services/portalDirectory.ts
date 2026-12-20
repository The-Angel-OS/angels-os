import type { Payload, PayloadHandler } from 'payload'

// Curated independently from indexing or federation. Public browsing grants no membership.
const open = new Map([[5,'clearwater-cruisin'],[45,'mlb'],[46,'uap'],[50,'hauntedmoon']])
const publisherIds=new Set(open.keys())
for(const entry of (process.env.NIMUE_OPEN_PORTALS || '').split(',')){
  const [id,slug]=entry.split(':')
  if (/^[1-9][0-9]*$/.test(id) && slug && /^[a-z0-9-]+$/.test(slug) && !publisherIds.has(Number(id))) open.set(Number(id),slug)
}
type Site = { id:number, slug?:string|null, domain?:string|null, status?:string|null }
export function isOpenSite(t:Site) {
  return t.status === 'active' && !!t.slug && open.get(t.id) === t.slug && t.domain === t.slug+'.spacesangels.com'
}
export function ownsSyncTarget(t:Site, uid:number, activeRole?:string) {
  if (!activeRole || t.status !== 'active') return false
  // Personal portals are provisioned with tenant_admin. On the legacy publisher
  // sites also verify the exact site and the designated account before listing.
  if (!publisherIds.has(t.id)) return activeRole === 'tenant_admin'
  if (!isOpenSite(t)) return false
  if (t.id === 5) return activeRole === 'tenant_admin' && [3,15,145].includes(uid)
  return (uid === 3 || uid === 145) && (activeRole === 'tenant_admin' || t.id === 45 || t.id === 46)
}
const reserved = new Set(['scheduler','errors','system-log','gotify','catch-all','leo','email-inbox','announcements','support'])
export function isSyncChannel(slug:string) {
  return /^[a-z0-9][a-z0-9-]{0,99}$/.test(slug) && !slug.startsWith('dm-') && !reserved.has(slug)
}

export function sourceEvidence(label:string) {
  // Device supplied provenance, never an independently verified time or position.
  const parsed=/^Nimue (screenshot|photo) (taken|added|snap) (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)$/.exec(label)
  if (!parsed || !Number.isFinite(Date.parse(parsed[3])) || new Date(parsed[3]).toISOString()!==parsed[3]) return {}
  return {sourceKind:parsed[1],sourceClock:parsed[2],sourceTime:parsed[3]}
}
async function memberships(db:Payload, uid:number) {
  const result = await db.find({collection:'tenant-memberships',depth:0,limit:500,overrideAccess:true,
    where:{and:[{user:{equals:uid}},{status:{equals:'active'}}]}})
  return new Map(result.docs.map(m=>[Number(m.tenant),String(m.role)] as const))
}
export async function verifyTarget(db:Payload, uid:number, id:number) {
  if (!Number.isSafeInteger(id) || id<1) return false
  const roles = await memberships(db,uid)
  if (!roles.has(id)) return false
  const t = await db.findByID({collection:'tenants',id,depth:0,overrideAccess:true})
  return ownsSyncTarget(t,uid,roles.get(id))
}
export const portalDirectory:PayloadHandler = async req=>{
  const {user}=await req.payload.auth({headers:req.headers})
  if (!user) return Response.json({error:'Sign in first'},{status:401})
  const roles=await memberships(req.payload, Number(user.id))
  const result=await req.payload.find({collection:'tenants',depth:0,limit:510,overrideAccess:true,
    where:{id:{in:[...open.keys(),...roles.keys()]}}})
  const sites=result.docs.flatMap(t=>{
    const sync=ownsSyncTarget(t,Number(user.id),roles.get(t.id))
    if ((!sync && !isOpenSite(t)) || !t.domain || !/^[a-z0-9-]+\.spacesangels\.com$/i.test(t.domain)) return []
    return [{id:t.id,name:t.name,slug:t.slug,domain:t.domain,sync,open:isOpenSite(t)}]
  })
  const target=Number(new URL(req.url || 'https://localhost').searchParams.get('target'))
  const headers={'Cache-Control':'private, no-store'}
  if (!target) return Response.json({sites,userId:user.id},{headers})
  if (!sites.some(s=>s.id===target && s.sync)) return Response.json({error:'Select your own portal'},{status:403})
  const channels=await dbChannels(req.payload,target)
  return Response.json({channels,userId:user.id},{headers})
}
async function dbChannels(db:Payload,target:number) {
  const result=await db.find({collection:'channels',depth:0,limit:500,overrideAccess:true,
    where:{tenant:{equals:target}}})
  const spaces=await db.find({collection:'spaces',depth:0,limit:500,overrideAccess:true,
    where:{tenant:{equals:target}}})
  const names=new Map(spaces.docs.filter(s=>s.visibility==="private" && s.slug==="ai-bus").map(s=>[s.id,s.name] as const))
  const spaceId=names.keys().next().value
  if (!spaceId) return []
  const list=result.docs.flatMap(c=>{
    const spaceId=Number(c.space)
    if (!c.slug || !isSyncChannel(c.slug) || !names.has(spaceId)) return []
    return [{name:c.name,slug:c.slug,spaceId,spaceName:names.get(spaceId)}]
  })
  for (const slug of ['photos','receipts','screenshots']) {
    if (!list.some(c=>c.slug===slug)) list.push({slug,name:slug+' (create on first use)',spaceId,spaceName:names.get(spaceId)})
  }
  return list
}
