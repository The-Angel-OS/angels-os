'use client'
import {markCommerce} from '@/components/EngagementChoice'
import React, { useEffect, useRef } from 'react'
import type { SignData } from '../../utilities/streetSignBlock'
import styles from './StreetSign.module.css'

function signal(event:string,id:string,s:SignData) {
  const w=window as Window & {gtag?:(...args:unknown[])=>void}
  try {
    w.gtag?.('event','street_sign_'+event,{sign_id:id,sign_kind:s.kind,portal:location.hostname})
  } catch { /* Optional analytics must never block navigation. */ }
}

async function send(body:Record<string,string>){
 const r=await fetch('/api/street-campaigns',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),keepalive:true,signal:AbortSignal.timeout(6000)})
 if(!r.ok)throw Error('Campaign unavailable')
 return r.json()
}

// A streamed route can remount the same placement during hydration. Share the draw
// inside this document, never across visitors, and release it after navigation.
const pending=new Map<string,ReturnType<typeof send>>()
function draw(placement:string){
 const key=location.pathname+'#'+placement
 const previous=pending.get(key)
 if(previous)return previous
 const request=send({action:'draw',placement})
 pending.set(key,request)
 setTimeout(()=>{if(pending.get(key)===request)pending.delete(key)},15000)
 return request
}

export function StreetSign({sign,placement}:{sign:SignData;placement:string}){
 const [choice,setChoice]=React.useState<{placement:string;sign:SignData;token?:string}|null>(null)
 useEffect(()=>{
  let active=true
  draw(placement).then(result=>{
   if(active)setChoice(result.hidden?null:{placement,sign:result.sign||sign,token:result.token})
  }).catch(()=>{if(active&&sign.kind==='house')setChoice({placement,sign})})
  return ()=>{active=false}
 },[placement,sign])
 if(!choice||placement!==choice.placement)return null
 return <Shown key={choice.token||placement} sign={choice.sign} placement={placement} token={choice.token}/>
}

export function Shown({sign:s,placement,token}:{sign:SignData;placement:string;token?:string}) {
  const ref=useRef<HTMLElement>(null)
  const viewed=useRef(false)
  const clicked=useRef(false)
  function count(event:'view'|'click'){
    const flag=event==='view'?viewed:clicked
    if(flag.current)return
    flag.current=true
    signal(event,placement,s)
    if(token)void send({action:event,token}).catch(()=>{})
  }
  useEffect(()=>{
    if(!ref.current||typeof IntersectionObserver==='undefined')return
    let visible=false
    const record=()=>{
      if(visible&&document.visibilityState==='visible'){
        observer.disconnect()
        count('view')
      }
    }
    const observer=new IntersectionObserver(entries=>{
      visible=entries.some(e=>e.intersectionRatio>=0.5)
      record()
    },{threshold:0.5})
    observer.observe(ref.current)
    document.addEventListener('visibilitychange',record)
    return ()=>{observer.disconnect();document.removeEventListener('visibilitychange',record)}
  },[placement,s,token])

  const paid=s.kind!=='house'
  const external=!s.url.startsWith('/')
  return <aside ref={ref} className="container" data-street-sign={s.kind} aria-label={s.title}>
    <div className={styles.sign+' '+styles[s.theme]}>
      <div className={styles.scene} aria-hidden="true">
        <svg viewBox="0 0 200 128" fill="none" stroke="currentColor" strokeWidth="1.5">
          {s.theme==='lunar'?<>
            <ellipse cx="94" cy="63" rx="90" ry="27" transform="rotate(-29 94 63)" opacity=".6"/>
            <circle cx="97" cy="61" r="44" fill="#182636"/>
            <path d="M97 17a44 44 0 1 0 0 88C57 86 68 30 97 17Z" fill="currentColor"/>
            <path d="M15 106Q67 108 166 36M145 20h12m-6-6v12M33 38h8m-4-4v8"/>
            <circle cx="119" cy="49" r="7"/><circle cx="103" cy="75" r="4"/>
          </>:s.theme==='coast'?<>
            <path d="M60 78a40 40 0 1 1 80 0Z" fill="currentColor"/>
            {[85,94,103,112].map((y,i)=><path key={y} transform={'translate('+i*8+' '+y+')'} d="M12 0q20-9 38 0t38 0t38 0t38 0"/>)}
            <path d="M14 72h172M16 37q8-6 17 2q9-8 17-5M148 33q6-4 12 1q6-6 14-4"/>
          </>:<>
            <path d="M94 110V20h10v90M44 25h90l17 15-17 15H44zM154 65H64L47 80l17 15h90z" fill="currentColor"/>
          </>}
        </svg>
      </div>
      <div className={styles.copy}>
        <strong>{s.kind==='affiliate'?'Affiliate link':paid?'Sponsored':'From the team'}</strong>
        <h2>{s.title}</h2><p>{s.description}</p>
        {s.kind==='affiliate'&&<small>We may earn a commission if you buy through this link.</small>}
      </div>
      <a href={s.url} target={external?'_blank':undefined}
        rel={paid?'sponsored nofollow noopener noreferrer':external?'noopener noreferrer':undefined}
        onClick={()=>{markCommerce('sign');count('click')}}>{s.label}<span aria-hidden="true">{external?'↗':'→'}</span></a>
    </div>
  </aside>
}
