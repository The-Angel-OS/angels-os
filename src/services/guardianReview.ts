import type { Payload, PayloadHandler } from 'payload'
import { createHmac } from 'node:crypto'
import base from './guardianSnapshot.json'

const endpoint = 'https://guardian-review-gateway.kenneth-courtney.workers.dev/review'
export const modules = ['src/utilities/editorialOrigin.ts','src/utilities/leoRouting.ts']
type Input = Record<string,unknown>
type Actor = {userId?:number|string; roles?:string[]; tenantId?:number|string}
export const definition = {
  name: 'guardian_review',
  description: 'Guardian Lab. Super-admin only. Inspect the pinned JavaScript, then test a single unique literal replacement in an isolated Cloudflare sandbox. Never submit secrets. Does not apply, merge or deploy edits. Always report the test outcome and the need for human review.',
  input_schema: { type:'object' as const, additionalProperties:false, properties:{
    action:{type:'string',enum:['snapshot','test']},
    path:{type:'string',enum:modules},
    before:{type:'string',description:'Unique exact source fragment.'},
    after:{type:'string',description:'Proposed replacement.'},
  }, required:['action','path'] }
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
  const edit=validateEdit(input)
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
    const index=modules.indexOf(String(input.path))
    if(index<0 || typeof input.path!=='string')return 'Error: Select an approved module.'
    if(input.action==='snapshot')return JSON.stringify({revision:base.revision,path:input.path,source:base.code[index]})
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
    return Response.json({lab:'connected',revision:ok.revision,regression:bad.status,reviewRequired:true},{headers:{'Cache-Control':'no-store'}})
  } catch {return Response.json({error:'Check failed'},{status:503})}
}
