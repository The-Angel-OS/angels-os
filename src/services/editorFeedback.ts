import type {Payload} from 'payload'
import {getSettings,setSetting} from './SettingService'
import {escapeText} from './issueIntake'
const scope={tenantId:46,entityName:'GuardianResearch',entityId:'editor-feedback'}
const valid=(id:string)=>/^[a-zA-Z0-9_-]{11}$/.test(id)
export async function ratings(payload:Payload){
 const all=await getSettings(payload,scope,{includePrivate:true})
 return Object.fromEntries(Object.entries(all).filter(([id,v])=>valid(id)&&['covered','useful'].includes(v)))
}
export async function feedback(payload:Payload,form:URLSearchParams){
 const id=form.get('video')||'',vote=form.get('vote')||''
 if(!valid(id)||!['covered','useful','clear'].includes(vote))return false
 if(vote==='clear'){
  if(!(await ratings(payload))[id])return false
 }else{
  const {recap}=await import('./researchDesk')
  if(!(await recap(payload)).picks.some(p=>p.watch.startsWith('https://www.youtube.com/watch?v='+id+'&')))return false
 }
 await setSetting(payload,scope,id,vote,{isPrivate:true})
 return true
}
export function feedbackHTML(items:{watch:string;topic:string;question:string;novelty:number}[],votes:Record<string,string>){
 const start=(id:string)=>`<form method="post"><input type="hidden" name="action" value="feedback"><input type="hidden" name="video" value="${escapeText(id)}">`
 return `<div id="editorial"><p>Novelty measures distance from the nearest archive match. Accuracy needs separate verification. Covered hides a video from the shortlist. Useful gives eligible clips a small boost.</p>
 ${items.map(p=>{
  const id=new URL(p.watch).searchParams.get('v')||''
  return `${start(id)}<p><a href="${escapeText(p.watch)}">${escapeText(p.topic)}</a> · novelty ${p.novelty}/100 · ${escapeText(p.question)}</p>
   <button name="vote" value="useful">Useful</button> <button name="vote" value="covered">Already covered</button></form>`
 }).join('')||'<p>No qualifying favorites.</p>'}
 <details><summary>Undo editorial choices (${Object.keys(votes).length})</summary>
 ${Object.entries(votes).filter(([id])=>valid(id)).map(([id,v])=>`${start(id)}<a href="https://www.youtube.com/watch?v=${id}">${id}</a> · ${escapeText(v)} <button name="vote" value="clear">Reset</button></form>`).join('')}</details></div>`
}
