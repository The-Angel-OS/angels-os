'use client'
import React,{useRef,useState} from 'react'
import css from './PromptIndex.module.css'
type Entry={id?:string;role:string;text?:string;content?:string;authorId?:string}
export function prompts(messages:Entry[],viewer?:string,edits?:Record<string,string>){
 return messages.flatMap((m,n)=>{
  if(m.role!=='user'||(viewer&&m.authorId&&String(m.authorId)!==viewer))return []
  const id=m.id??String(n)
  const text=(edits?.[id]??m.content??m.text??'').replace(/\s+/g,' ').trim()
  return [{id,text:text||'Attachment'}]
 })
}
export function PromptIndex({messages,viewer,edits,more,busy,load}:{messages:Entry[];viewer?:string;edits?:Record<string,string>;more?:boolean;busy?:boolean;load?:()=>void}){
 const items=React.useMemo(()=>prompts(messages,viewer,edits),[messages,viewer,edits])
 const [open,setOpen]=useState(false)
 const [query,setQuery]=useState('')
 const [active,setActive]=useState('')
 const pinned=useRef(false)
 const root=useRef<HTMLDivElement>(null)
 const trigger=useRef<HTMLButtonElement>(null)
 const panelId=React.useId()
 const expanded=Boolean(more&&load)
 const close=()=>{pinned.current=false;setOpen(false);setQuery('')}
 React.useEffect(()=>{
   if(!open)return
   const outside=(e:Event)=>{if(!root.current?.contains(e.target as Node))close()}
   document.addEventListener('pointerdown',outside)
   return ()=>document.removeEventListener('pointerdown',outside)
 },[open])
 if(items.length<2&&!expanded)return null
 function jump(id?:string){
  const scroller=root.current?.parentElement
  if(!scroller)return
  const el=Array.from(scroller.querySelectorAll<HTMLElement>('[data-prompt-key]')).find(e=>e.dataset.promptKey===id)
  if(id!==undefined&&!el)return
  const top=el?scroller.scrollTop+el.getBoundingClientRect().top-scroller.getBoundingClientRect().top-42:scroller.scrollHeight
  const reduce=window.matchMedia('(prefers-reduced-motion: reduce)').matches
  scroller.scrollTo({top,behavior:reduce?'instant':'smooth'})
  if(el&&!reduce)el.animate([{boxShadow:'0 0 0 2px #d9a043'},{boxShadow:'0 0 0 2px transparent'}],{duration:1800})
  setActive(id||'')
  trigger.current?.focus({preventScroll:true})
  close()
 }
 return <div className={css.anchor} ref={root} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();trigger.current?.focus({preventScroll:true});close()}}}
 onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))close()}}>
 <div className={css.rail} onPointerEnter={e=>{if(e.pointerType==='mouse')setOpen(true)}} onPointerLeave={()=>{if(!pinned.current&&!root.current?.contains(document.activeElement))close()}}>
 <button type="button" ref={trigger} className={css.trigger} aria-label="Jump to a prompt" aria-expanded={open} aria-controls={panelId}
 onClick={()=>{if(pinned.current)close();else{pinned.current=true;setOpen(true)}}}>
 <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M3 4h1m3 0h10M3 10h1m3 0h7M3 16h1m3 0h10"/></svg>
 <span>{items.length}</span>
 </button>
 {open&&<nav id={panelId} aria-label="Prompt history" className={css.panel} onFocus={()=>{pinned.current=true}}>
 <header><b>Your prompts</b><button type="button" onClick={()=>jump()}>Latest ↓</button></header>
 <input aria-label="Find a prompt" placeholder="Find a prompt…" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key!=='Escape')e.stopPropagation()}}/>
 <div className={css.rows}>
 {expanded&&<button type="button" disabled={busy} onClick={load}>{busy?'Loading…':'↑ Load earlier messages'}</button>}
 {items.map(({id,text},i)=>text.toLowerCase().includes(query.toLowerCase().trim())&&
 <button key={id} type="button" aria-current={id===active?'location':undefined} onClick={()=>jump(id)} title={text.slice(0,400)}>
 <small>{String(i+1).padStart(2,'0')}</small><span>{text.slice(0,180)}</span></button>)}
 {!items.some(x=>x.text.toLowerCase().includes(query.toLowerCase().trim()))&&<p>No matches in loaded messages.</p>}
 </div>
 </nav>}
 </div></div>
}
