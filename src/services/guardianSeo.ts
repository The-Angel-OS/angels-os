import type { PayloadHandler } from 'payload'
import { setSetting } from '@/services/SettingService'
const scope = { entityName:'ScheduledJobs',entityId:'global' }
const sites = [[1,'www'],[5,'clearwater-cruisin'],[45,'mlb'],[46,'uap'],[50,'hauntedmoon'],[11,'wheredideveryonego']] as const

export function searchRequest(now: number) {
  const date = (days:number)=>new Date(now-days*86400000).toISOString().slice(0,10)
  return {startDate:date(10),endDate:date(4),dimensions:['page'],rowLimit:2500,dataState:'final'}
}
async function search() {
  const refresh = process.env.GSC_READONLY_REFRESH_TOKEN
  const id = process.env.GOOGLE_CLIENT_ID
  const secret = process.env.GOOGLE_CLIENT_SECRET
  if (!refresh || !id || !secret) return { status:'disconnected',rows:[] }
  try {
    const auth = await fetch('https://oauth2.googleapis.com/token',{method:'POST',signal:AbortSignal.timeout(8000),
      body:new URLSearchParams({client_id:id,client_secret:secret,refresh_token:refresh,grant_type:'refresh_token'})})
    if (!auth.ok) throw Error()
    const {access_token:token}=await auth.json()
    if (!token) throw Error()
    const res=await fetch('https://www.googleapis.com/webmasters/v3/sites/sc-domain%3Aspacesangels.com/searchAnalytics/query',{
      method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify(searchRequest(Date.now())),signal:AbortSignal.timeout(12000)})
    if (!res.ok) throw Error()
    const rows: {keys:string[],impressions:number,clicks:number,ctr:number}[]=(await res.json()).rows || []
    return {status:'connected',rows}
  } catch { return {status:'unavailable',rows:[]} }
}

export const seoReport:PayloadHandler=async req=>{
  if (!process.env.CRON_SECRET || req.headers.get('authorization') !== 'Bearer '+process.env.CRON_SECRET)
    return Response.json({error:'Unauthorized'},{status:401})
  const analytics=await search()
  const reports=[]
  for (const [tenant,slug] of sites) {
    const origin='https://'+slug+'.spacesangels.com'
    const docs=await req.payload.find({collection:'posts',limit:75,sort:'-publishedOn',depth:0,overrideAccess:true,
      select:{slug:true,title:true,meta:{description:true}},
      where:{and:[{tenant:{equals:tenant}},{_status:{equals:'published'}},
        {or:[{access:{equals:'public'}},{access:{exists:false}}]}]}})
    const thin=docs.docs.filter(p=>!p.meta?.description?.trim() || p.meta.description.trim()===p.title?.trim())
    const candidate=analytics.rows.filter(r=>r.keys[0]?.startsWith(origin+'/') && r.impressions>=50 && r.ctr<0.02)
      .sort((a,b)=>b.impressions-a.impressions)[0]
    const advice=[]
    if (thin.length) advice.push('Write a specific description for '+origin+'/posts/'+thin[0]?.slug+' ('+thin.length+' of '+docs.docs.length+' recent posts need review).')
    if (candidate) advice.push('Review title and search intent for '+candidate.keys[0]+' ('+candidate.clicks+' clicks from '+candidate.impressions+' impressions).')
    if (!advice.length) advice.push(docs.docs.length?'Check related links on '+origin+'/posts/'+docs.docs[0]?.slug:'Review the homepage and plan a first article.')
    reports.push({tenant,origin,advice})
  }
  const report={at:new Date().toISOString(),search:analytics.status,window:searchRequest(Date.now()),reports}
  if (new URL(req.url!).pathname.endsWith('/daily')) {
    await setSetting(req.payload,{...scope,tenantId:1},'guardian-seo',JSON.stringify(report),{isPrivate:true})
    const {daily}=await import('./guardianMaintenance')
    const engineering=await daily(req.payload)
    return Response.json({ok:true,count:reports.length,engineering:engineering.healthy})
  }
  return Response.json(report,{headers:{'Cache-Control':'no-store'}})
}
