import type { Payload, PayloadHandler } from 'payload'
import { createHmac } from 'node:crypto'
import {modules,readSource} from './guardianSource'
export {modules} from './guardianSource'
import base from './guardianSnapshot.json'

const endpoint = 'https://guardian-review-gateway.kenneth-courtney.workers.dev/review'
type Input = Record<string,unknown>
type Actor = {userId?:number|string; roles?:string[]; tenantId?:number|string}
export const definition = {
  name: 'guardian_review',
  description: 'Guardian Lab. Super-admin only. Use captain without a path for a platform overview of publishing, search, maintenance and reviews. For briefing use a path like src/utilities/worksCanonical.ts. Use briefing for latest daily checks and human decision history by module. Explain the next check for each failure. Flag stale or missing evidence. Never describe a change as tested until the test action passes on the pinned revision. Include the failing symptom and the verification step with any repair proposal. Respect previous rejections. Identical proposals return their existing decision. Use source to read approved GitHub TypeScript and snapshot to inspect pinned JavaScript. Test one JS edit via test. For an explicitly requested patch use propose with a single-line literal shared by both sources, then return reviewUrl to the human. For an explicitly requested multi-file proposal use bundle with edits for 2–5 distinct permitted paths. Tests run individually and as one publication workflow. You cannot approve patches. Never submit secrets. Does not apply, merge or deploy edits. Always report the test outcome and the need for human review.',
  input_schema: { type:'object' as const, additionalProperties:false, properties:{
    action:{type:'string',enum:['snapshot','source','test','propose','bundle','briefing','captain']},
    edits:{type:'array',minItems:2,maxItems:5,items:{type:'object',properties:{path:{type:'string',enum:modules},before:{type:'string'},after:{type:'string'}},required:['path','before','after']}},
    path:{type:'string',enum:modules},
    before:{type:'string',description:'Unique exact source fragment.'},
    after:{type:'string',description:'Proposed replacement.'},
  }, required:['action'] }
}

export async function authorized(payload:Payload,actor:Actor) {
  const id=Number(actor.userId)
  if(!Number.isSafeInteger(id)||id<1||!actor.roles?.includes('super_admin')) return false
  const user=await payload.findByID({collection:'users',id,depth:0,overrideAccess:true,select:{roles:true}})
  return Boolean(user?.roles?.includes('super_admin'))
}

export function validateEdit(input:Input) {
  const {path,before,after}=input
  const index=modules.indexOf(String(path))
  if(typeof path!=='string'||index<0||typeof before!=='string'||typeof after!=='string'||before===after||
    !before.trim()||before.length+after.length>4096||after.includes('\0')||base.code[index].split(before).length!==2)
    throw Error('Invalid edit')
  return {path,before,after}
}

export async function runLab(input:Input) {
  const edit=Array.isArray(input.edits)?{edits:input.edits.map(validateEdit)}:validateEdit(input)
  const key=process.env.GUARDIAN_REVIEW_KEY
  if(!key) throw Error('Missing gateway key')
  const body=JSON.stringify(edit)
  const stamp=String(Date.now())
  const mac=createHmac('sha256',key).update('review-v1\n'+stamp+'\n'+body).digest('hex')
  const res=await fetch(endpoint,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000),
    headers:{'content-type':'application/json','x-guardian-time':stamp,'x-guardian-signature':mac},body})
  if(!res.ok) throw Error('Lab unavailable')
  const data=await res.json()
  if(data.engine!=='quickjs'||data.revision!==base.revision||data.reviewRequired!==true||
     !['passed','failed','invalid','execution_failed'].includes(data.status)) throw Error('Unexpected lab response')
  return {status:data.status as string,revision:base.revision,reviewRequired:true,applied:false}
}

export async function guardianReview(payload:Payload,input:Input,actor:Actor) {
  try {
    if(!await authorized(payload,actor)) return 'Error: Only a signed-in super admin can use Guardian Lab.'
    if(input.action==='captain'||(input.action==='briefing'&&!input.path)){
      const {briefing}=await import('./guardianBriefing')
      const research=await import('./researchWatch').then(m=>m.roundup(payload)).catch(()=>null)
      const shop = await (async () => {
        const tenant = (await payload.find({collection:'tenants',where:{slug:{equals:'clearwater-cruisin'}},
          limit:1,depth:0,overrideAccess:true})).docs[0]
        if (!tenant) return null
        const {getTenantPODSettings,sanitizePODSettingsForClient}=await import('@/lib/fulfillment/config')
        const status=sanitizePODSettingsForClient(await getTenantPODSettings(payload,tenant.id))
        const orders=await payload.count({collection:'orders',where:{tenant:{equals:tenant.id}},overrideAccess:true})
        return {portal:tenant.slug,orders:orders.totalDocs,printifyConnected:status.printify.connected,
          printifyCheckout:false,plannedCheckout:'Square',costs:'Review supplier variant costs in Products. Settlement unverified.'}
      })().catch(()=>null)
      return JSON.stringify({...await briefing(payload),research,shop,community:{
        path:'/community',channel:'Community / main',audience:'Anyone can read notices. Sign in to contribute.',
        share:'Start a new message with [public] and a space. Only post with explicit approval.',
        guide:'/learn',docs:'/dashboard/docs'
      }})
    }
    if(input.action==='bundle'){
      const {recordProposal}=await import('./guardianLedger')
      return JSON.stringify(await recordProposal(payload,input,actor))
    }
    const index=modules.indexOf(String(input.path))
    if(index<0 || typeof input.path!=='string')return 'Error: Use captain without path for an overview or select one exact path from '+modules.join(', ')+'. Do not repeat the same call.'
    if(input.action==='briefing'){
      const {history}=await import('./guardianLedger')
      const {latest}=await import('./guardianMaintenance')
      return JSON.stringify({path:input.path,reviewUrl:'https://www.spacesangels.com/api/guardian/reviews',
        maintenance:await latest(payload),recent:await history(payload,input.path),applied:false})
    }
    if(input.action==='snapshot')return JSON.stringify({revision:base.revision,path:input.path,source:base.code[index]})
    if(input.action==='source')return JSON.stringify(await readSource(input.path))
    if(input.action==='propose'){
      const {recordProposal}=await import('./guardianLedger')
      return JSON.stringify(await recordProposal(payload,input,actor))
    }
    if(input.action==='test')return JSON.stringify(await runLab(input))
    return 'Error: Unknown Guardian action.'
  } catch { return 'Error: Guardian could not verify the request or test result. No code was applied.' }
}

// Synthetic checks only. The monitoring credential never authorizes user-supplied edits.
export const guardianHealth:PayloadHandler=async req=>{
  const secret=process.env.CRON_SECRET
  if(!secret||req.headers.get('authorization')!=='Bearer '+secret)return Response.json({error:'Unauthorized'},{status:401})
  try {
    const edit={path:modules[1],before:'return "critical"',after:'return /* check */ "critical"'}
    const ok=await runLab(edit)
    const bad=await runLab({...edit,after:'return "low"'})
    if(ok.status!=='passed'||bad.status!=='failed')throw Error()
    const {prepare,prepareBundle}=await import('./guardianLedger')
    const combined=await prepareBundle({edits:[
      {path:modules[1],before:'input.length > 1100',after:'input.length > 1100 /* check */'},
      {path:modules[3],before:'return shortMatch[1]',after:'return /* check */ shortMatch[1]'}]})
    if(combined.status!=='passed')throw Error()
    const patch=await prepare({path:modules[1],before:'input.length > 1100',after:'input.length > 1150'})
    if(patch.status!=='passed')throw Error()
    return Response.json({github:'verified',combined:combined.integration,patch:patch.digest,lab:'connected',revision:ok.revision,regression:bad.status,reviewRequired:true},{headers:{'Cache-Control':'no-store'}})
  } catch {return Response.json({error:'Check failed'},{status:503})}
}
