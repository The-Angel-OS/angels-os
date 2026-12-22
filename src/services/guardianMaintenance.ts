import type { Payload, PayloadHandler } from 'payload'
import { getJsonSetting, setSetting } from './SettingService'
import { modules } from './guardianSource'
import { prepare } from './guardianLedger'
import base from './guardianSnapshot.json'

const scope = { entityName:'ScheduledJobs', entityId:'global', tenantId:1 }
const key = 'guardian-engineering'
const anchors = ['.test(origin)', 'input.length > 1100', 'work.published &&', 'return shortMatch[1]', '!reserved.has(slug)']
const breaks = ['https://www.spacesangels.com','input.length > 1100','work.publicAccess === true','return shortMatch[1]','!reserved.has(slug)']
const replacements = ['https://example.invalid','input.length > 0','work.publicAccess === false','return null','true']

export async function investigate(){
  const checks = await Promise.all(modules.map(async (path,i) => {
    try {
      const before = anchors[i]
      const good = await prepare({path,before,after:before+' /* check */'})
      const bad = await prepare({path,before:breaks[i],after:replacements[i]})
      return {path, status:good.status==='passed' && bad.status==='failed' ? 'verified' : 'investigate',
        control:good.status, regression:bad.status}
    } catch {
      return {path,status:'unavailable'}
    }
  }))
  return {at:new Date().toISOString(), revision:base.revision, checks,
    healthy:checks.every(c=>c.status==='verified')}
}
type Report = Awaited<ReturnType<typeof investigate>>
export function nextCheck(check:{status:string;control?:string;regression?:string},stale:boolean) {
  if(stale)return 'Refresh the daily checks against the pinned revision before suggesting an edit.'
  if(check.status==='unavailable')return 'Check the pinned source and lab connection. Restore access and rerun both controls.'
  if(check.control!=='passed')return 'The unchanged behavior failed. Reproduce the baseline in Guardian Lab before isolating a code change.'
  if(check.regression!=='failed')return 'The negative control did not fail as expected. Inspect the regression assertion and verify it catches the broken edit.'
  if(check.status!=='verified')return 'Conflicting evidence. Repeat both controls before proposing a repair.'
  return 'Both controls behaved as expected. Reproduce the reported symptom separately before editing.'
}
export async function latest(payload:Payload){
  const result = await getJsonSetting<Report>(payload,scope,key)
  if(!result || !Array.isArray(result.checks))return null
  const age = Date.now()-Date.parse(result.at)
  const stale=result.revision!==base.revision || !Number.isFinite(age) || age<0 || age>36*3600000
  return {...result, stale,checks:result.checks.map(check=>({...check,next:nextCheck(check,stale)}))}
}

export async function daily(payload:Payload){
  const report=await investigate()
  await setSetting(payload,scope,key,JSON.stringify(report),{isPrivate:true})
  const {opportunity}=await import('./guardianBriefing')
  await setSetting(payload,scope,'guardian-shorts',JSON.stringify(await opportunity()),{isPrivate:true})
  const {inspectPlaces}=await import('./placeAudit')
  await inspectPlaces(payload).catch(()=>payload.logger?.warn?.('Channel audit unavailable'))
  const {refreshResearch}=await import('./researchDesk')
  await refreshResearch(payload).catch(()=>payload.logger?.warn?.('UAP feed refresh unavailable'))
  const {collectFieldNote}=await import('./fieldNotes')
  await collectFieldNote(payload).catch(()=>payload.logger?.warn?.('Archive comparison unavailable'))
  await import('./researchWatch').then(m=>m.scan(payload)).catch(()=>payload.logger?.warn?.('Research watch unavailable'))
  await import('./continuity').then(async m=>{await m.queueDispatch(payload);await m.automaticDispatch(payload)}).catch(()=>payload.logger?.warn?.('Dispatch queue unavailable'))
  await import('./issueIntake').then(m=>m.refreshIssues(payload)).catch(()=>payload.logger?.warn?.('GitHub issue intake unavailable'))
  return report
}

// A fixed maintenance run only. No user-supplied edits, approval or publishing.
export const maintenance:PayloadHandler=async req=>{
  if(!process.env.CRON_SECRET || req.headers.get('authorization')!=='Bearer '+process.env.CRON_SECRET)
    return new Response(null,{status:401})
  const report=await daily(req.payload)
  return Response.json(report,{status:report.healthy?200:503,headers:{'Cache-Control':'no-store'}})
}
