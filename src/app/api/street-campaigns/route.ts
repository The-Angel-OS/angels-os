import { getPayload } from 'payload'
import config from '@payload-config'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { CampaignError, manageCampaign,serve } from '@/services/campaigns'

export const dynamic='force-dynamic'
export async function POST(req:Request) {
 const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
 try{
  if(!req.headers.get('content-type')?.startsWith('application/json') || req.headers.get('sec-fetch-site')==='cross-site')return json({error:'Same-origin JSON required.'},403)
  const text=await req.text()
  if(text.length>48000)return json({error:'Campaign too large.'},413)
  const input=JSON.parse(text)
  if(!input||typeof input!=='object'||Array.isArray(input))return json({error:'Invalid request.'},400)
  const {tenantId}=await resolveTenantFromHeaders()
  if(!tenantId)return json({error:'No portal.'},404)
  const db=await getPayload({config})
  if(['draw','view','click'].includes(input.action))return json(await serve(db,tenantId,input))
  const {user}=await db.auth({headers:req.headers})
  if(!user)return json({error:'Sign in to manage campaigns.'},401)
  return json(await manageCampaign(db,tenantId,Number(user.id),input))
 }catch(e){
  if(e instanceof CampaignError)return json({error:e.message},400)
  if(e instanceof SyntaxError)return json({error:'Invalid request.'},400)
  console.error('Street Sign campaign request failed',e instanceof Error?e.name:'Error')
  return json({error:'Campaign service temporarily unavailable.'},503)
 }
}
