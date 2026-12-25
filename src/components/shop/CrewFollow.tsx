'use client'
import {useEffect,useState} from 'react'
const url='/api/payload-preferences/clearwater-crew-v1'
export function CrewFollow({newest}:{newest:string}){
 const [saved,set]=useState<string|null>(null)
 const [state,status]=useState('loading')
 useEffect(()=>{
   const c=new AbortController()
   fetch(url,{credentials:'same-origin',cache:'no-store',signal:c.signal}).then(async r=>{
     if(r.status===401||r.status===403){status('guest');return}
     if(!r.ok)throw Error()
     const data=await r.json()
     if(data.value===null && data.message){
       const me=await fetch('/api/users/me?depth=0',{cache:'no-store',signal:c.signal})
       if(!me.ok || !(await me.json()).user?.id){status('guest');return}
     }
     const value=data.value
     if(c.signal.aborted)return
     set(value?.following===true?String(value.latest):null)
     status('')
   }).catch(()=>{if(!c.signal.aborted)status('unavailable')})
   return ()=>c.abort()
 },[])
 async function change(following:boolean){
   status('saving')
   try{
     const r=await fetch(url,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
       body:JSON.stringify({value:{following,latest:following?newest:null}})})
     if(!r.ok || (await r.json()).doc?.value?.following!==following)throw Error()
     set(following?newest:null);status('')
   }catch{status('Could not save. Try again.')}
 }
 if(state==='guest')return <a className="underline" href="/login">Sign in to follow the crew</a>
 if(state==='loading'||state==='unavailable')return null
 return <div className="text-sm">
   {saved && saved!==newest && <button className="mr-3 text-amber-300 underline" disabled={state==='saving'} onClick={()=>change(true)}>New since your last check · Mark seen</button>}
   <button disabled={state==='saving'} className="rounded-full border px-4 py-2" onClick={()=>change(!saved)}>{saved?'Following · Unfollow':'Follow the crew'}</button>
   <p role="status" className="mt-1 text-xs text-slate-300">{state || 'Account reminder here only. No emails.'}</p>
 </div>
}
