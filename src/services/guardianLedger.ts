import type {Payload,PayloadHandler} from 'payload'
import {randomUUID} from 'node:crypto'
import {authorized,runLab,validateEdit} from './guardianReview'
import {readSource,patchFor,sha256} from './guardianSource'
import base from './guardianSnapshot.json'

const origin='https://www.spacesangels.com'
const route='/api/guardian/reviews'
const uuid=/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/
type Row={id:string;requester:number;revision:string;module_path:string;diff:string;digest:string;test_status:string;decision:string|null;reviewer:number|null;created_at:Date}
function store(payload:Payload) {
  const db=payload.db as any
  const pool=db.pool ?? db.drizzle?.session?.client
  if(!pool?.query)throw Error('No ledger')
  return pool as {query:(sql:string,args?:unknown[])=>Promise<{rows:Row[]}>}
}
export async function history(payload:Payload,path:string){
  const {rows}=await store(payload).query(
    "SELECT id,revision,digest,test_status,decision,created_at FROM guardian_patch_reviews WHERE $1=ANY(string_to_array(module_path,' + ')) ORDER BY created_at DESC LIMIT 10",[path])
  return rows.map(r=>({reviewUrl:origin+route+'?id='+r.id,revision:r.revision,digest:r.digest,
    lab:r.test_status,decision:r.decision??'pending',created:r.created_at}))
}
export async function prepare(input:Record<string,unknown>){
  const edit=validateEdit(input)
  const pinned=await readSource(edit.path)
  const diff=patchFor(pinned.source,edit)
  const result=await runLab(edit)
  return {...result,path:edit.path,diff,digest:sha256(diff)}
}
export async function prepareBundle(input:Record<string,unknown>){
 if(!Array.isArray(input.edits)||input.edits.length<2||input.edits.length>5)throw Error('Choose 2â€“5 files')
 const edits=input.edits.map(x=>validateEdit(x)).sort((a,b)=>a.path.localeCompare(b.path))
 if(new Set(edits.map(e=>e.path)).size!==edits.length)throw Error('Duplicate file')
 const parts=await Promise.all(edits.map(e=>prepare(e)))
 if(parts.some(p=>p.revision!==base.revision))throw Error('Inconsistent revision')
 const integration=parts.every(p=>p.status==='passed')?(await runLab({edits})).status:'skipped'
 const diff=parts.map(p=>p.diff).join('')
 return {path:parts.map(p=>p.path).join(' + '),revision:base.revision,digest:sha256(diff),diff,
   integration,status:integration==='passed'?'passed':'failed',reviewRequired:true,applied:false,
   tests:parts.map(p=>({path:p.path,status:p.status}))}
}

export async function recordProposal(payload:Payload,input:Record<string,unknown>,actor:{userId?:number|string;tenantId?:number|string;roles?:string[]}){
  if(!await authorized(payload,actor))throw Error('Forbidden')
  const candidate=input.action==='bundle'?await prepareBundle(input):await prepare(input)
  const {rows}=await store(payload).query(
    'SELECT id,decision,test_status FROM guardian_patch_reviews WHERE revision=$1 AND module_path=$2 AND digest=$3 ORDER BY created_at DESC LIMIT 1',
    [candidate.revision,candidate.path,candidate.digest])
  if(rows.length){
    const previous=rows[0]
    return {...candidate,id:previous.id,reviewUrl:origin+route+'?id='+previous.id,
      repeated:true,decision:previous.decision??'pending',originalTest:previous.test_status}
  }
  const id=randomUUID()
  await store(payload).query(
    'INSERT INTO guardian_patch_reviews(id,requester,tenant,revision,module_path,diff,digest,test_status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
    [id,actor.userId,actor.tenantId??null,candidate.revision,candidate.path,candidate.diff,candidate.digest,candidate.status])
  return {id,reviewUrl:origin+route+'?id='+id,...candidate}
}
const esc=(v:unknown)=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}
const deny=(status:number)=>new Response(null,{status,headers})
type Report=Awaited<ReturnType<typeof import('./guardianMaintenance').latest>>
export function renderReview(rows:Row[],report:Report=null){
  const summary=report ? '<h2>Daily engineering checks</h2><p>'+esc(report.at)+' · '+
    (report.stale?'Stale report':report.healthy?'All controls passed':'Needs investigation')+'</p>'+
    '<p>Verified means the control passed and a deliberately broken edit failed on the pinned revision.</p>'+
    '<p>Proposal history covers '+(rows.length===1?'the displayed proposal':'the latest 25 proposals')+'. Approval does not confirm deployment.</p>'+
    report.checks.map(c=>{
      const matches=rows.filter(r=>r.module_path.split(' + ').includes(c.path))
      const recent=matches.slice(0,3).map(r=>{
        const state=r.revision!==base.revision?'Previous revision':sha256(r.diff)!==r.digest?'Integrity check failed':
          r.decision==='rejected'?'Rejected':r.test_status!=='passed'?'Needs repair':
          r.decision==='approved'?'Approved for manual application':'Ready for review'
        return '<li><a href="'+route+'?id='+encodeURIComponent(r.id)+'">'+esc(new Date(r.created_at).toISOString())+
          '</a> · '+state+' · Lab '+esc(r.test_status)+'</li>'
      }).join('')
      const prompt=report.stale?'Refresh both controls before proposing a repair.':
        c.status==='verified'?'Reproduce the reported symptom separately and show the evidence before proposing a patch.':
        'Investigate the failed checks. Compare earlier attempts and propose a minimal regression test before editing.'
      return '<article><h3>'+esc(c.path)+' · '+esc(c.status)+'</h3><p>'+esc(c.next)+'</p>'+
        '<details><summary>Leo investigation prompt and proposal history ('+matches.length+')</summary>'+
        '<p>Ask Leo about '+esc(c.path)+' on revision '+esc(report.revision)+'. '+prompt+'</p>'+
        (recent?'<ol>'+recent+'</ol>':'<p>No matching proposals in this view.</p>')+'</details></article>'
    }).join('')
    : '<p>No daily report available.</p>'
  const cards=rows.map(r=>{
    const status=esc(r.test_status)
    const active=!r.decision && r.revision===base.revision && sha256(r.diff)===r.digest
    return `<article><small>Requested by user ${r.requester} Â· ${esc(new Date(r.created_at).toISOString())}</small>
<h2>${esc(r.module_path)}</h2><p>Lab result <strong>${status}</strong> Â· ${esc(r.decision || 'Awaiting review')}${r.reviewer?' by user '+r.reviewer:''}</p>
<small>Base ${esc(r.revision)}<br>Patch SHA-256 ${esc(r.digest)}</small>
${r.module_path?.includes(' + ')?'<p>Passing requires the individual tests and the combined publication workflow. Run the full repository suite before merging.</p>':''}
<pre>${esc(r.diff)}</pre>
<a href="?id=${esc(r.id)}&amp;download=1">Download patch</a>
${active?`<form action="${route}" method="post">
<input type="hidden" name="id" value="${esc(r.id)}"><input type="hidden" name="digest" value="${esc(r.digest)}">
${status==='passed'?'<button name="decision" value="approved">Approve for manual application</button>':''}
<button name="decision" value="rejected">Reject</button></form>`:''}</article>`
  }).join('')
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Guardian patch reviews</title>
<style>body{max-width:940px;margin:3rem auto;padding:0 18px;background:#0c1826;color:#eef6fa;font:16px/1.55 system-ui;overflow-wrap:anywhere}article{margin-top:24px;padding:24px;border:1px solid #355365;border-radius:14px}pre{overflow:auto;padding:16px;background:#08121c}small,a{color:#9cdbfa}button{font:inherit;margin:15px 14px 0 0;padding:10px 15px;cursor:pointer;border:0;border-radius:7px}button[value=approved]{background:#87e6ca}</style>
<a href="/api/guardian/bridge">Captainâ€™s briefing</a> Â· <a href="${route}">Recent proposals</a><h1>Guardian patch reviews</h1>
<p>Approval records your decision. Code changes, merges and deployment remain separate. Review the diff and run the repository tests before applying it.</p>
${summary}
${cards||'<p>No proposals yet.</p>'}</html>`
}

export const reviewPage:PayloadHandler=async req=>{
  try{
    const user=req.user
    if(user?.collection!=='users'||!await authorized(req.payload,{userId:user.id,roles:user.roles??[]}))return deny(403)
    const url=new URL(req.url||origin)
    const pool=store(req.payload)
    if(req.method==='POST'){
      if(req.headers.get('origin')!==origin||req.headers.get('sec-fetch-site')!=='same-origin'||
         req.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded'||!req.text)return deny(403)
      const body=new URLSearchParams(await req.text())
      const id=body.get('id')||'',digest=body.get('digest')||'',decision=body.get('decision')||''
      if(!uuid.test(id)||!/^[a-f0-9]{64}$/.test(digest)||!['approved','rejected'].includes(decision))return deny(400)
      const {rows}=await pool.query(
        `UPDATE guardian_patch_reviews SET decision=$1,reviewer=$2,decided_at=now()
          WHERE id=$3 AND digest=$4 AND revision=$5 AND decision IS NULL
          AND ($1='rejected' OR test_status='passed') RETURNING id`,
        [decision,user.id,id,digest,base.revision])
      if(!rows.length)return deny(409)
      return Response.redirect(origin+route+'?id='+id,303)
    }
    const id=url.searchParams.get('id')
    if(id!==null&&!uuid.test(id))return deny(400)
    const {rows}=id?await pool.query('SELECT * FROM guardian_patch_reviews WHERE id=$1',[id]):
      await pool.query('SELECT * FROM guardian_patch_reviews ORDER BY created_at DESC LIMIT 25')
    if(id&&!rows.length)return deny(404)
    if(id && url.searchParams.get('download')==='1'){
      if(sha256(rows[0].diff)!==rows[0].digest)return deny(409)
      return new Response(rows[0].diff,{headers:{...headers,'Content-Type':'text/plain; charset=utf-8','Content-Disposition':'attachment; filename="guardian-'+id+'.patch"'}})
    }
    const {latest}=await import('./guardianMaintenance')
    const report=await latest(req.payload).catch(()=>null)
    return new Response(renderReview(rows,report),{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}})
  } catch {return deny(503)}
}
