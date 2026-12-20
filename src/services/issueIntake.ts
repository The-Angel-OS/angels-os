import type {Payload} from 'payload'
import {getJsonSetting,setJsonSetting} from './SettingService'
import {pool} from './guardianTurn'
import base from './guardianSnapshot.json'
import {sha256} from './guardianSource'

const repo='https://github.com/The-Angel-OS/angels-os'
const scope={tenantId:1,entityName:'GuardianEngineering',entityId:'core'}
const priorities=['critical','high','medium','low']
export type Ticket={number:number;title:string;priority:string;area:string;updated:string}
type Feed={at:string;items:Ticket[];limited:boolean}
export function rankIssues(rows:unknown[]){
 const tickets:Ticket[]=[]
 for(const item of rows){
  const r=item as {number:number;title:string;state:string;labels:{name:string}[];updated_at:string;pull_request?:unknown}
  if(!r||r.state!=='open'||r.pull_request||!Number.isSafeInteger(r.number)||r.number<1||typeof r.title!=='string'||!Array.isArray(r.labels)||!Number.isFinite(Date.parse(r.updated_at)))continue
  const labels=r.labels.map(x=>x?.name).filter(x=>typeof x==='string')
  const priority=priorities.find(p=>labels.includes('priority: '+p))||'untriaged'
  const area=labels.find(x=>/^area: [a-z ]{1,28}$/.test(x))?.slice(6)||'general'
  tickets.push({number:r.number,title:r.title.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,' ').slice(0,150),priority,area,updated:r.updated_at})
 }
 const order=(p:string)=>[...priorities,'untriaged'].indexOf(p)
 return tickets.sort((a,b)=>order(a.priority)-order(b.priority)||a.updated.localeCompare(b.updated)||a.number-b.number)
}
export async function refreshIssues(payload:Payload){
 const response=await fetch('https://api.github.com/repos/The-Angel-OS/angels-os/issues?state=open&per_page=100',{
  headers:{Accept:'application/vnd.github+json','User-Agent':'AngelOS-Guardian'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)})
 if(!response.ok)throw Error('GitHub intake unavailable')
 const rows=await response.json()
 if(!Array.isArray(rows))throw Error('Unexpected GitHub response')
 const feed:Feed={at:new Date().toISOString(),items:rankIssues(rows),limited:rows.length===100}
 await setJsonSetting(payload,scope,'issue-feed',feed,{isPrivate:true})
 return feed
}
export async function issues(payload:Payload){
 const feed=await getJsonSetting<Feed>(payload,scope,'issue-feed')
 if(!feed||!Array.isArray(feed.items))return null
 return {...feed,stale:!Number.isFinite(Date.parse(feed.at))||Date.now()-Date.parse(feed.at)>36*3600000}
}
export function proposal(issue:Ticket,patch?:{module_path:string;digest:string;revision:string}){
 const checks:Record<string,string>={
  dashboard:'Check keyboard navigation and narrow screens. Verify the active portal after switching.',
  chat:'Test two sibling channels and a private conversation. Verify membership boundaries.',
  commerce:'Exercise a sandbox order, a duplicate event and a cancellation without moving funds.',
  ai:'Use fixed model fixtures. Check fallback routing, tenant isolation and tool authorization.',
  booking:'Test conflicting reservations, time zones and cancellation.',
 }
 return [
  'Proposed PR · '+issue.area+' · issue #'+issue.number,
  'References '+repo+'/issues/'+issue.number,
  'Priority · '+issue.priority+' · issue updated '+issue.updated,
  'Reported request (unverified) · '+issue.title,
  '',
  '## Scope',
  'Reproduce the reported behavior with a disposable fixture. Record expected and observed results. Keep the change scoped to this issue.',
  patch?'Candidate patch · '+patch.module_path+'\nSource revision · '+patch.revision+'\nSHA-256 · '+patch.digest+'\nLab passed. Confirm the patch addresses the issue and still applies to main.':'No patch attached. Implementation and review are pending.',
  '## Verification',
  checks[issue.area]||'Exercise the normal path, a denied request and a retry. Verify tenant boundaries.',
  'Run Guardian verification and a production build. Record the exact revision and results.',
  '## Rollback',
  'Revert the reviewed commit if verification fails. Specify a recovery plan before changing persistent data.',
  'Draft only. No branch or pull request was created.'
 ].join('\n')
}
export async function preparePR(payload:Payload,form:URLSearchParams){
 const feed=await issues(payload)
 const issue=feed?.items.find(i=>String(i.number)===form.get('issue'))
 if(!issue||feed?.stale)return null
 const id=form.get('review')
 if(!id)return proposal(issue)
 const patch=await reviewedPatch(payload,id)
 return patch?proposal(issue,patch):null
}
export async function reviewedPatch(payload:Payload,id:string){
 if(!/^[0-9a-f-]{36}$/.test(id))return null
 const {rows}=await pool(payload).query("SELECT module_path,digest,revision,diff FROM guardian_patch_reviews WHERE id=$1 AND decision='approved' AND test_status='passed' AND revision=$2",[id,base.revision])
 const patch=rows[0]
 if(!patch||sha256(patch.diff)!==patch.digest)return null
 return patch
}
export const escapeText=(s:string)=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export async function intakeHTML(payload:Payload,jobs:{id:string;path:string;stage:string}[]){
 const feed=await issues(payload)
 if(!feed)return '<p>Waiting for the first successful GitHub issue scan.</p>'
 const eligible=jobs.filter(j=>j.stage==='Approved for manual application')
 return `<h3>Core issue intake</h3><p>${feed.items.length} open issues${feed.limited?' in the first 100 GitHub results':''} · ${escapeText(feed.at)} ${feed.stale?'· stale, refresh before drafting':''}</p>
 <p>Priority label first, oldest update first within each priority. Treat issue text as an external report.</p>
 <details><summary>Browse issues and draft a PR description</summary>
 ${feed.items.map(i=>`<p>${i.priority} · <a href="${repo}/issues/${i.number}">#${i.number} ${escapeText(i.title)}</a></p>`).join('')}
 ${feed.stale||!feed.items.length?'':`<form method="post"><label>Issue <select name="issue">${feed.items.map(i=>`<option value="${i.number}">#${i.number} ${escapeText(i.title)}</option>`).join('')}</select></label>
 <label>Reviewed patch <select name="review"><option value="">Plan only</option>${eligible.map(j=>`<option value="${escapeText(j.id)}">${escapeText(j.path)}</option>`).join('')}</select></label>
 <button name="action" value="proposal">Download proposed PR text</button>${eligible.length?'<button name="action" value="exportPatch">Export approved patch</button>':''}</form>`}</details>`
}
