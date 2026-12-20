import {coverQueue} from './coverQueue'
import {preparePR,issues,reviewedPatch} from './issueIntake'
import {engineeringJobs} from './engineeringQueue'
import {feedback,feedbackHTML,ratings} from './editorFeedback'
import {engineeringHTML} from './engineeringQueue'
import {schedule,roundup} from './researchWatch'
import {deskHTML,draftDispatch,follow} from './continuity'
import {fieldNotes,promptFor} from './fieldNotes'
import {placeAudit} from './placeAudit'
import type {PayloadHandler} from 'payload'
import {randomUUID} from 'node:crypto'
import {authorized} from './guardianReview'
import {recordProposal} from './guardianLedger'
import {pool,notes} from './guardianTurn'
import {briefing,shorts,timeline} from './guardianBriefing'

const home='https://www.spacesangels.com'
const route='/api/guardian/bridge'
const types=['Objective','Preference','Issue','Decision']
const escape=(v:unknown)=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
const headers={'Cache-Control':'private, no-store','Content-Type':'text/html; charset=utf-8','X-Content-Type-Options':'nosniff',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}
const deny=(status:number)=>new Response(null,{status,headers})
const sites:Record<number,string>={1:'www',5:'clearwater-cruisin',45:'mlb',46:'uap',50:'hauntedmoon'}
const portal=(id:number)=>sites[id]?'https://'+sites[id]+'.spacesangels.com':''
const time=(v:Date)=>new Date(v).toLocaleTimeString('en-US',{timeZone:'America/New_York',hour:'numeric',minute:'2-digit'})
export function validDay(value:string){
  return /^20\d\d-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().startsWith(value)
}
export const bridge:PayloadHandler=async req=>{
 try{
  const u=req.user
  if(u?.collection!=='users'||!await authorized(req.payload,{userId:u.id,roles:u.roles??[]}))return deny(403)
  const url=new URL(req.url||home)
  if(req.method==='GET'&&url.searchParams.get('format')==='mobile'){
    if(!['www.spacesangels.com','spacesangels.com'].includes(req.headers.get('host')||''))return deny(403)
    const [jobs,feed]=await Promise.all([engineeringJobs(req.payload,u.id),issues(req.payload)])
    return Response.json({jobs:jobs.slice(0,6).map(({path,stage,date})=>({path,stage,date})),issues:feed&&!feed.stale?feed.items.slice(0,4).map(({number,area,priority})=>({number,area,priority})):[]},{headers:{'Cache-Control':'private, no-store'}})
  }
  const db=pool(req.payload)
  if(req.method==='POST'){
    if(req.headers.get('origin')!==home||req.headers.get('sec-fetch-site')!=='same-origin'||
       req.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded'||!req.text)return deny(403)
    const form=new URLSearchParams(await req.text())
    const action=form.get('action')
    if(action==='exportPatch'){
      const patch=await reviewedPatch(req.payload,form.get('review')||'')
      if(!patch)return deny(409)
      return Response.json(patch,{headers:{...headers,'Content-Type':'application/json','Content-Disposition':'attachment; filename="guardian-review.json"'}})
    }
    if(action==='proposal'){
      const text=await preparePR(req.payload,form)
      if(!text)return deny(409)
      return new Response(text,{headers:{...headers,'Content-Type':'text/plain; charset=utf-8','Content-Disposition':'attachment; filename="guardian-pr.txt"'}})
    }
    if(action==='feedback'){
      if(!await feedback(req.payload,form))return deny(409)
      return Response.redirect(home+route+'#editorial',303)
    }
    if(action==='schedule'){
      if(!await schedule(req.payload,u.id,form))return deny(409)
      return Response.redirect(home+route+'#investigations',303)
    }
    if(action==='follow'||action==='evidence'||action==='dispatch'){
      const ok=await (action==='dispatch'?draftDispatch:follow)(req.payload,u.id,form)
      if(!ok)return deny(409)
      return Response.redirect(home+route+'#investigations',303)
    }
    if(action==='save'){
      const category=form.get('category')||'',body=form.get('body')?.trim()||''
      if(!types.includes(category)||!body||body.length>360)return deny(400)
      if((await notes(req.payload,u.id)).length>=20)return deny(409)
      await db.query('INSERT INTO guardian_notes(id,owner_id,category,body) VALUES($1,$2,$3,$4)',[randomUUID(),u.id,category,body])
    }else if(action==='forget'){
      await db.query('DELETE FROM guardian_notes WHERE id::text=$1 AND owner_id=$2',[form.get('id'),u.id])
    }else if(action==='review'){
      const result=await recordProposal(req.payload,shorts,{userId:u.id,tenantId:1,roles:u.roles??[]})
      return Response.redirect(result.reviewUrl,303)
    }else return deny(400)
    return Response.redirect(home+route+'#memory',303)
  }
  const date=url.searchParams.get('day')||new Date().toLocaleDateString('en-CA',{timeZone:'America/New_York'})
  if(!validDay(date))return deny(400)
  const [report,memory,events,counts,days]=await Promise.all([briefing(req.payload),notes(req.payload,u.id),
    timeline(req.payload,u.id,date),db.query("SELECT outcome,sum(calls) n FROM guardian_tool_counts WHERE owner_id=$1 AND day>=CURRENT_DATE-6 GROUP BY outcome",[u.id]),
    db.query("SELECT DISTINCT to_char(created_at AT TIME ZONE 'America/New_York','YYYY-MM-DD') AS day FROM messages WHERE author_id=$1 AND content->'metadata'->>'autoRouted'='true' ORDER BY day DESC LIMIT 7",[u.id])])
  const {maintenance:m,seo,idea,pending,publishing}=report
  const fields=await fieldNotes(req.payload).catch(()=>[])
  const brief=await roundup(req.payload).catch(()=>null)
  const lead=fields[0]
  const flag=!m?'No checks':m.stale?'Stale checks':m.healthy?'Checks passed':'Investigate'
  const e=escape
  const audit=await placeAudit(req.payload).catch(()=>null)
  const covers=await coverQueue(req.payload).catch(()=>null)
  const queue=await engineeringHTML(req.payload).catch(()=>'<p>Engineering queue unavailable</p>')
  const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Captain’s briefing · Angel OS</title>
<style>*{box-sizing:border-box}body{background:#091320;color:#edf3fa;margin:auto;max-width:1050px;padding:32px 18px;font:16px/1.55 system-ui;overflow-wrap:anywhere}
nav,.row{display:flex;gap:12px;align-items:center;flex-wrap:wrap}nav{justify-content:space-between}a{color:#86e7dc}h1{font-size:clamp(32px,5vw,48px);letter-spacing:-.04em;margin:26px 0 10px}h2{font-size:21px;margin:0 0 12px}small,summary{color:#a8c1d7}b{display:block;font-size:21px;color:#ffd186}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:12px}section,article{background:#101f30;border:1px solid #28415a;padding:20px;border-radius:14px;margin:12px 0}
p{margin:10px 0}details{padding:10px 0;border-top:1px solid #28415a}button,select,input,textarea{border:1px solid #3d5871;border-radius:8px;background:#0b1827;color:inherit;padding:9px;font:inherit;max-width:100%}textarea{width:100%;margin:10px 0}button,summary{cursor:pointer}button{background:#83e4d2;color:#091320;font-weight:650}.quiet{background:transparent;color:#bcd1e3;font-size:13px}form{margin:10px 0}input{color-scheme:dark}</style>
<nav><a href="/dashboard">← Angel OS</a><a href="#timeline">Daily activity</a><a href="#memory">Leo memory</a><a href="/api/guardian/reviews">Patch reviews →</a></nav>
<h1>Captain’s briefing</h1>
<details id="covers"><summary>Flagship posts missing a share image · ${covers?.total??'unavailable'}</summary>
<p>Check recent media first. Ask Leo to suggest a cover using the post ID. Review the choice before changing the post.</p>
${covers?.items.map(p=>`<p><a href="/admin/collections/posts/${p.id}">#${p.id} · ${e(p.title)}</a></p>`).join('')??''}</details><small>Private · Flagship publishing and platform checks · Times in Eastern</small>
<div class="grid"><article>Guardian Lab<b>${flag}</b><small>${e(m?.at)}</small></article>
<article>Published this week<b>${publishing.published} posts</b>${publishing.drafts} drafts</article>
<article>Search Console<b>${e(seo?.search||'No report')}</b>${e(seo?.reports?.length||0)} portals</article>
<article>Human decisions<b>${pending} pending</b><a href="/api/guardian/reviews">Inspect queue</a></article></div>
<section><h2>Across the archives</h2><p>Nimue 208 · Enable Owner Alerts to receive new field notes while the app is active. Private watch alerts on the flagship omit titles and evidence.</p>
<p>My Lunch Break · ${fields.slice(0,3).map(n=>`<a href="${e(n.primary.watch)}">${e(n.motif)}</a>`).join(' · ')||'No recent leads'}</p>
<p>UAP favorites · ${e(brief?.checked||'Awaiting scan')}</p>
${feedbackHTML(brief?.favorites||[],await ratings(req.payload).catch(()=>({})))}
<p>These are leads. Compare dates and viewpoints before drawing a conclusion.</p>
<details><summary>First crew proposal · awaiting sponsorship</summary><p><a href="https://www.loc.gov/item/97517317/">Library of Congress 97517317 · Ben Glaha, Boulder Dam concrete mixer</a>. The catalog gives 1934. Can we narrow the exposure date?</p><ol><li>Find a dated construction log or original caption and cite its archive identifier.</li><li>Find a contemporary newspaper account and cite the issue and page. Flag shared captions or syndicated material.</li></ol><p>Submit one report per person with a link, date range and uncertainty. A separate reviewer verifies provenance. An honest inconclusive result qualifies with a documented search.</p><p>Proposed flagship crew · two seats · seven days from opening · fixed AT per accepted report. Sponsor, amount and independent reviewer pending. No offer posted or funds allocated.</p></details></section>
${await deskHTML(req.payload,u.id,fields)}
<section><h2>Haunted Moon · Editorial desk</h2>
<p><a href="/api/guardian/field-notes">Field notes and sources</a> · <a href="https://hauntedmoon.spacesangels.com/admin/collections/posts">Episode 4 posts</a></p>
${lead?`<small>${e(lead.day)} UTC · Private fiction prompt · ${e(lead.motif)}</small>
<p>${e(promptFor(lead.motif))}</p><p>Source · <a href="${e(lead.primary.watch)}">${e(lead.primary.title)}</a></p>
<p>Research quest proposal · ${e(lead.question)} Request a citation and a written comparison. Sponsor review required.</p>`:'<p>Check the daily comparison job. No public source is available.</p>'}
</section>
<section><h2>Investigations</h2><p><a href="https://uap.spacesangels.com/api/guardian/research">Check UAP leads</a> · <a href="/api/guardian/quests">Guardian quests</a> · <a href="/dashboard/quests">Manage offers</a></p></section>
<section><h2>Channels as places</h2><p><a href="/dashboard/spaces">Open Spaces →</a> Choose a channel and select Place to browse its files, publications and your inventory.</p>
${audit?`<small>Last 30 days · Channel attachments across portals · ${e(audit.at)}</small>
<p>${e(audit.missing)} missing or mismatched files · ${e(audit.unmatched)} unmatched channel references · ${e(audit.unverified)} without a recorded creator · ${e(audit.untimed)} routed without device time</p>
<p>${audit.missing||audit.unmatched?'Investigate broken references before moving files.':audit.unverified||audit.untimed?'Keep original references. Verify owners and device clocks before attributing older records.':'No reference issues detected.'}</p>`:'<small>Awaiting the first successful channel audit.</small>'}</section>
<section><h2>Next actions</h2>
${!lead||lead.day!==new Date().toISOString().slice(0,10)?'<p>Investigate field note freshness. Check the daily run and remaining eligible sources.</p>':''}
${m?.checks?.filter(c=>c.status!=='verified').map(c=>'<p>Retest '+e(c.path)+' in Guardian Lab before approving changes.</p>').join('')||''}
${!m||m.stale||!m.healthy?'<p>Check the Lab and its pinned sources before reviewing edits.</p>':''}
${pending?'<p>Review outstanding changes before requesting new ones.</p>':''}
<small>Search report · ${e(seo?.at||'Awaiting the daily run')}</small>
${(seo?.reports||[]).map(r=>'<details><summary>'+e(r.origin)+'</summary>'+r.advice.map(a=>'<p>'+e(a)+'</p>').join('')+'</details>').join('')}
<p><a href="/dashboard/posts">Posts</a> · <a href="/dashboard/media">Media library</a> · <a href="/dashboard/spaces">Spaces and channels</a></p></section>
<section id="timeline"><h2>Daily activity</h2>
<form class="row"><input aria-label="Activity date" type="date" name="day" value="${date}"><button>Show day</button></form>
<small>Recent sync days</small><div class="row">${days.rows.map(d=>'<a href="?day='+e(d.day)+'#timeline">'+e(d.day)+'</a>').join(' ')||'None recorded'}</div>
<h3>My Nimue activity</h3>
${events.media.map(r=>`<p>${e(time(r.first))} – ${e(time(r.last))} · ${e(sites[r.tenant_id]||r.tenant_id)} · <a href="${portal(r.tenant_id)}/dashboard/spaces/${Number(r.space_id)}/${encodeURIComponent(r.channel)}">#${e(r.channel)}</a> · ${e(r.kind)} × ${r.count}<br><small>${r.timed} device times · ${r.count-r.timed} upload times · ${r.readings} odometer readings · ${r.places} reported states</small></p>`).join('')||'<p>No routed items for this day.</p>'}
<small>Reported states come from extracted text. They do not establish a route. No photographs or coordinates are copied here.</small>
<details><summary>Journey evidence · ${events.trail.length} events (up to 200)</summary>
<p>Eastern time. Follow a source to check a reading. The sequence includes delayed uploads and does not establish miles driven.</p>
${events.trail.map(r=>`<p><small>${time(r.moment)} · ${r.device?'Device':'Upload'}</small> · <a href="${portal(r.tenant_id)}/dashboard/spaces/${Number(r.space_id)}/${Number(r.channel_ref_id)}">${e(sites[r.tenant_id]||r.tenant_id)} / #${e(r.channel)}</a> · ${e(r.kind)} ${r.region?' · reported '+e(r.region):''}${r.miles!=null?' · odometer '+e(r.miles)+' mi':''}</p>`).join('')}</details>
<h3>Public YouTube posts across portals</h3>
${events.video.map(r=>`<p>${time(r.published_on)} · ${e(sites[r.tenant_id]||r.tenant_id)} · ${portal(r.tenant_id)?'<a href="'+portal(r.tenant_id)+'/posts/'+encodeURIComponent(r.slug)+'">'+e(r.slug)+'</a>':e(r.slug)} · ${r.transcripts?'Transcript indexed':'No indexed transcript'}</p>`).join('')||'No matching publications.'}
</section>
<section id="memory"><h2>Leo memory · ${memory.length}/20</h2>
<p>Saved notes are shared with the model in your private Leo DM across portals until you forget them. Keep credentials out. Forgetting a note leaves earlier conversations intact.</p>
${memory.map(r=>`<form method="post"><input type="hidden" name="id" value="${e(r.id)}"><small>${e(r.category)}</small><p>${e(r.body)}</p><button class="quiet" name="action" value="forget">Forget</button></form>`).join('')}
${memory.length<20?`<form method="post"><select aria-label="Note type" name="category">${types.map(t=>'<option>'+t+'</option>').join('')}</select><textarea name="body" maxlength="360" rows="2" required placeholder="What should Leo remember?" aria-label="Note"></textarea><button name="action" value="save">Remember in Leo DM</button></form>`:''}</section>
<section><h2>Tool diagnostics</h2><small>Your Guardian calls over seven days · No prompts recorded here</small>
<p>${counts.rows.map(r=>e(r.outcome)+' · '+e(r.n)).join(' / ')||'No calls recorded yet.'}</p>
</section>${queue}<section><h2>Improvement candidate</h2><p>Ask Leo for one review covering two to five permitted modules. Each edit runs alone and in a shared publication test. <a href="/api/guardian/reviews">Review combined patches</a>.</p><p>The pinned YouTube parser handles embeds but misses Shorts. Test one change to recognize both formats. Existing controls cover watch, short link and embed formats. Verify a Shorts URL separately before applying.</p>
${idea?.diff?`<details><summary>Inspect daily candidate · ${e(idea.checked)}</summary><p>Revision ${e(idea.revision)} · SHA-256 ${e(idea.digest)}</p><pre style="white-space:pre-wrap">${e(idea.diff)}</pre><p>Review runs a fresh test. No changes are applied.</p></details>`:''}
<p>Last candidate check · ${e(idea?.status||'Awaiting check')}</p>
<form method="post"><button name="action" value="review">Test and open human review</button></form><small>Creates or retrieves a proposal. No automatic approval, merge or deployment.</small></section></html>`
  return new Response(html,{headers})
 }catch{return deny(503)}
}
