import {coverQueue} from './coverQueue'
import {issues,intakeHTML} from './issueIntake'
import type {Payload} from 'payload'
import base from './guardianSnapshot.json'
import {pool} from './guardianTurn'


type Job={id:string;module_path:string;revision:string;test_status:string;decision:string|null;created_at:Date}
export function stage(row:Job) {
 if(row.decision==='rejected')return 'Rejected'
 if(row.revision!==base.revision)return 'Retest on current revision'
 if(row.test_status!=='passed')return 'Needs repair'
 return row.decision==='approved'?'Approved for manual application':'Awaiting human review'
}

// The review ledger is the queue. Never copy a patch or decision to a second store.
export async function engineeringJobs(payload:Payload,requester?:number){
 const {rows}=await pool(payload).query(`SELECT id,module_path,revision,test_status,decision,created_at
   FROM guardian_patch_reviews WHERE ($1::int IS NULL OR requester=$1)
   ORDER BY (decision IS NULL) DESC,created_at DESC,id DESC LIMIT 50`,[requester??null])
 return (rows as Job[]).map(r=>({id:r.id,path:r.module_path,stage:stage(r),date:new Date(r.created_at).toISOString().slice(0,10),
   review:'/api/guardian/reviews?id='+encodeURIComponent(r.id)}))
}

export async function engineeringContext(payload:Payload,user:number){
 const actor=await payload.findByID({collection:'users',id:user,depth:0,overrideAccess:true,select:{roles:true}})
 if(!actor?.roles?.includes('super_admin'))return ''
 const rows=await engineeringJobs(payload,user)
 const feed=await issues(payload).catch(()=>null)
 const intake=feed&&!feed.stale?feed.items.slice(0,6).map(({number,area,priority})=>({number,area,priority})):[]
 const missing=await coverQueue(payload).catch(()=>null)
 const missingShareImagePostIds=missing?.items.map(p=>p.id)??[]
 return rows.length||intake.length||missingShareImagePostIds.length?'\nEngineering queue for this operator. Read-only context. Approval never means deployed. Draft PR descriptions in /api/guardian/bridge#engineering. '+JSON.stringify({reviews:rows.slice(0,6),issues:intake,missingShareImagePostIds}):''
}
const esc=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
export async function engineeringHTML(payload:Payload){
 const jobs=await engineeringJobs(payload)
 return `<section id="engineering"><h2>Leo’s engineering queue</h2>
 <p>Lab test → human review → manual application. Approval never deploys a patch.</p>
 <p>${jobs.filter(j=>j.stage==='Awaiting human review').length} awaiting review · ${jobs.filter(j=>j.stage==='Needs repair').length} need repair · ${jobs.length} shown, open proposals first</p>
 ${jobs.map(j=>`<details><summary>${j.stage} · ${esc(j.path)}</summary><p>Submitted ${j.date} · <a href="${j.review}">Inspect tests and diff</a></p></details>`).join('')||'<p>No proposals yet. Run the improvement candidate below or ask Leo to test a supported change.</p>'}
 <a href="/api/guardian/reviews">Review decisions and test history</a>
 ${await intakeHTML(payload,jobs).catch(()=>'<p>Issue intake unavailable.</p>')}</section>`
}
