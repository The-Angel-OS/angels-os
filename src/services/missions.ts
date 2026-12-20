import type {PayloadHandler} from 'payload'
import type {Quest} from '@/payload-types'
import {pool} from './guardianTurn'

const path='/api/guardian/quests'
const escape=(v:unknown)=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
function plain(n:any):string{return typeof n?.text==='string'?n.text:Array.isArray(n?.children)?n.children.map(plain).join(' '):''}
export function crew(q:Quest){
 const cap=q.requirements?.maxParticipants||0
 return (q.metadata as {collaborative?:boolean}|null)?.collaborative===true&&!!q.payout?.amount&&Number.isInteger(cap)&&cap>=2&&cap<=50
}
export function openForReport(q:Quest,now=Date.now()){
 const r=q.requirements,p=q.payout
 return ((q.metadata as any)?.collaborative!==true||crew(q))&&['posted','active'].includes(q.status)&&(!r?.startsAt||Date.parse(r.startsAt)<=now)&&(!r?.expiresAt||Date.parse(r.expiresAt)>now)
  &&!r?.timeLimit&&!r?.prerequisites&&!r?.teamSize&&(!r?.minParticipants||r.minParticipants===1)
  &&(!p?.amount||(p.type==='fixed'&&p.paymentMethod==='angel_token'&&Number.isSafeInteger(p.amount)&&p.amount>0))
  &&!q.objectives?.some(o=>o.required!==false&&o.verificationMethod!=='manual')
  &&!q.evidenceRequirements?.some(o=>o.required!==false&&o.type!=='text_report')
}

export const missions:PayloadHandler=async req=>{
 const u=req.user,host=req.headers.get('host')?.toLowerCase()
 const headers={'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}
 const fail=(status=403)=>new Response(status===403?'Sign in to this portal as an active member.':'Quest unavailable or changed. Refresh and try again.',{headers,status})
 if(!u&&req.method==='GET'&&!new URL(req.url!).searchParams.has('format'))return new Response('<meta name="viewport" content="width=device-width,initial-scale=1"><h1>Guardian quests</h1><p>Sign in to this portal, then open Guardian quests in your dashboard.</p><a href="/dashboard">Sign in</a>',{status:403,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}})
 if(u?.collection!=='users'||!host||!/^([a-z0-9-]+\.)?spacesangels\.com$/.test(host))return fail()
 const db=pool(req.payload)
 const site=(await db.query(`SELECT t.id,t.name FROM tenants t JOIN tenant_memberships m ON m.tenant_id=t.id
   WHERE t.domain=$1 AND m.user_id=$2 AND m.status='active' LIMIT 1`,[host==='spacesangels.com'?'www.spacesangels.com':host,u.id])).rows[0]
 if(!site)return fail()
 const options={req,user:u,overrideAccess:false,depth:0} as const
 const post=req.method==='POST'
 let id=0,form=new URLSearchParams()
 if(post){
   if(req.headers.get('origin')!=='https://'+host||req.headers.get('sec-fetch-site')!=='same-origin'||
     req.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded'||!req.text)return fail()
   form=new URLSearchParams(await req.text())
   id=Number(form.get('id'))
   if(!Number.isSafeInteger(id)||id<=0||id>2147483647)return fail(400)
 }
 const client=post?await (db as any).connect():null
 try{
  if(client){
    await client.query('BEGIN')
    if(!(await client.query('SELECT pg_try_advisory_xact_lock(6182,$1) locked',[site.id])).rows[0].locked)return fail(409)
  }
  const {docs}=await req.payload.find({...options,collection:'quests',limit:60,sort:'-updatedAt',
    where:{and:[{tenant:{equals:site.id}},{status:{in:['posted','active','completed','expired','paused','cancelled']}},...(post?[{id:{equals:id}}]:[])]}})
  const {rows}=await db.query(`SELECT quest_id,count(*) FILTER(WHERE status NOT IN ('abandoned','rejected'))::int members,
    count(*) FILTER(WHERE status IN ('submitted','under_review','approved','paid'))::int reports,
    max(id) FILTER(WHERE participant_id=$2) mine FROM quest_participations WHERE tenant_id=$1 AND quest_id=ANY($3::int[]) GROUP BY quest_id`,[site.id,u.id,docs.map(d=>d.id)])
  const own=await req.payload.find({...options,collection:'quest-participations',limit:60,
    where:{and:[{tenant:{equals:site.id}},{participant:{equals:u.id}},{id:{in:rows.map(r=>r.mine).filter(Boolean).concat(0)}}]}})
  const sponsored=docs.some(q=>q.payout?.amount && q.payout.paymentMethod==='angel_token')
  const wallet=sponsored?(await req.payload.find({collection:'wallets',overrideAccess:true,limit:1,depth:0,
    where:{and:[{tenant:{equals:site.id}},{account:{equals:'float:tenant:'+site.id}},{tokenKind:{equals:'AT'}}]}})).docs[0]:null
  const reserved=sponsored?Number((await db.query('SELECT coalesce(sum(amount),0) AS held FROM guardian_quest_holds WHERE tenant_id=$1',[site.id])).rows[0]?.held??0):0
  const cards=docs.flatMap(q=>{
    const row=rows.find(r=>r.quest_id===q.id),mine=own.docs.find(r=>r.id===row?.mine)
    const cap=q.requirements?.maxParticipants,count=row?.members||0
    if(!mine&&!['posted','active'].includes(q.status))return []
    const amount=q.payout?.amount||0
    const awaitingFunds=amount>0 && q.payout?.paymentMethod==='angel_token' && (Number(wallet?.balance||0)-reserved<amount || amount>1_000_000)
    const action=!openForReport(q)?null:mine?(['accepted','in_progress'].includes(mine.status)?'submit':null):
      !awaitingFunds&&!row?.mine&&(!cap||count<cap)?'accept':null
    const escrow=crew(q)&&(q.metadata as any)?.escrow===true
    return [{escrow,id:q.id,title:q.title,revision:q.updatedAt,description:plain(q.description?.root).slice(0,3000),
      objectives:[...(q.objectives||[]),...(q.evidenceRequirements||[])].map(o=>o.description).filter(Boolean),
      closes:q.requirements?.expiresAt,participants:count,capacity:cap,questStatus:q.status,status:mine?.status,
      crew:crew(q),reports:crew(q)?Number(row?.reports||0):undefined,awaitingFunds:!mine&&awaitingFunds,reward:q.payout?.amount?q.payout.amount+' '+(q.payout.paymentMethod==='angel_token'?'AT':q.payout.currency+' minor units')+' · '+q.payout.type:'Volunteer',
      payout:mine?.payoutStatus,action}]
  })
  if(post){
    const card=cards.find(c=>c.id===id)
    if(!card?.action||card.action!==form.get('action')||card.revision!==form.get('revision'))return fail(409)
    const now=new Date().toISOString()
    if(card.action==='accept'){
      await req.payload.create({...options,collection:'quest-participations',data:{tenant:site.id,quest:id,participant:u.id,status:'accepted',acceptedAt:now}})
    }else{
      const mine=own.docs.find(d=>d.quest===id),text=form.get('report')?.trim()
      if(!mine||!text||text.length>4000)return fail(400)
      await req.payload.update({...options,collection:'quest-participations',id:mine.id,data:{status:'submitted',submittedAt:now,
        evidence:[...(mine.evidence||[]),{type:'text_report',text,submittedAt:now}]}})
    }
    return new Response(null,{status:303,headers:{...headers,Location:path+'#q'+id}})
  }
  if(new URL(req.url!).searchParams.get('format')==='json')return Response.json({portal:site.name,cards},{headers})
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Guardian quests</title><style>body{background:#0a1623;color:#e8f1fc;font:17px/1.55 system-ui;margin:auto;padding:6vw;max-width:42rem}a,small{color:#86dfdb}article{border-top:1px solid #365367;padding:1.5em 0}textarea{display:block;width:95%;font:inherit;padding:2%;margin:1em 0}button{background:#8de6cd;color:#0a1623;padding:.75em 1em;border:0;border-radius:8px;font:inherit}strong{color:#f6c67c}</style>
  <a href="/dashboard">← ${escape(site.name)}</a><h1>Guardian quests</h1>
  <p>Choose a mission and submit your findings for review. Only manual report quests with supported terms can be joined here. Rewards require approval.</p>
  ${cards.map(c=>`<article id="q${c.id}"><small>${c.participants} joined${c.capacity?' of '+c.capacity:''} · ${escape(c.questStatus)} · ${escape(c.status||'Not joined')}</small>
  <h2>${escape(c.title)}</h2><strong>${escape(c.reward)}</strong> ${c.awaitingFunds?' · Sponsor funding needs review':c.reward!=='Volunteer'?c.status&& !['abandoned','rejected','paid'].includes(c.status)&&c.payout!=='paid'?c.escrow?' · AT held in escrow':' · Reserved on this quest board, subject to sponsor balance':' · Per approved report':''} ${c.payout?' · '+escape(c.payout):''}
  ${c.crew?`<p>Shared investigation · ${c.reports} reports received. Each crew member files a separate report.</p>`:''}
  <p>${escape(c.description)}</p>${c.objectives.map(o=>'<p>• '+escape(o)+'</p>').join('')}${c.closes?'<p>Closes '+escape(c.closes)+'</p>':''}
  ${c.action?`<form method="post"><input type="hidden" name="id" value="${c.id}"><input type="hidden" name="revision" value="${escape(c.revision)}">
  ${c.action==='submit'?'<label>Report and source links<textarea name="report" rows="6" required maxlength="4000"></textarea></label>':''}
  <button name="action" value="${c.action}">${c.action==='accept'?'Join quest':'Send for review'}</button></form>`:''}</article>`).join('')||'<p>No open quests here yet.</p>'}
  <article><small>EXPLORATION · NO REWARD</small><h2>Follow a lead</h2><a href="https://uap.spacesangels.com/api/guardian/research">UAP · Check a witness account</a><p>Compare the original recording with a second source. Where do the accounts differ?</p>
  <a href="https://hauntedmoon.spacesangels.com/">Episode 4 · Haunted Moon</a><p>Explore the setting and compare discoveries with your crew.</p></article></html>`,{headers:{...headers,'Content-Type':'text/html; charset=utf-8'}})
 }finally{if(client){try{await client.query('ROLLBACK')}finally{client.release()}}}
}
