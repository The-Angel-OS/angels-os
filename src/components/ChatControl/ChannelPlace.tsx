'use client'

import React,{useEffect,useState} from 'react'
import {Bookmark,CalendarDays,ChevronLeft,FileText,MapPin,Search,RefreshCw} from 'lucide-react'

type Item={tags?:string[];copies?:number;family?:number;id:number;url:string;thumb?:string;title?:string;filename?:string;alt?:string;
  category?:string;mime_type?:string;device_time?:string;event_time?:string;stamp?:string;miles?:string;region?:string;
  message_id?:number;shared?:boolean;pinned?:boolean;saved?:boolean}
type View={topics?:{tag:string;n:number}[];similar?:number;portal:string;space:string;name:string;manage:boolean;total?:number;available?:number;
  collected?:number;undated?:number;items:Item[];quests?:{id:number;title:string}[]}
const tabs=['All','Gallery','Documents','Screenshots','Receipts','Video','Similar','Posts','Pages','Products','Inventory']
const stamp=(date:string)=>new Date(date).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})
const button='inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted disabled:opacity-50'
export function ChannelPlace({channel,space,back,jump}:{channel:string;space:string;back:()=>void;jump:(id:string)=>void}){
  const [tab,setTab]=useState('All')
  const [term,setTerm]=useState('')
  const [q,setQ]=useState('')
  const [day,setDay]=useState('')
  const [catalog,setCatalog]=useState(false)
  const [page,setPage]=useState(1)
  const [revision,refresh]=useState(0)
  const [view,setView]=useState<View>()
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [working,setWorking]=useState(false)
  const published=['Posts','Pages','Products'].includes(tab)
  const kind=published?tab.toLowerCase():tab
  const params=new URLSearchParams({id:channel,space,kind,q,day:published?'':day,page:String(page),catalog:catalog?'1':'0'})
  const url='/api/guardian/place?'+params
  useEffect(()=>{const timer=setTimeout(()=>{setQ(term.trim());setPage(1)},260);return ()=>clearTimeout(timer)},[term])
  useEffect(()=>{
    const controller=new AbortController()
    setError('');setBusy(true);setView(undefined)
    fetch(url,{credentials:'same-origin',cache:'no-store',signal:controller.signal}).then(async r=>{
      if(!r.ok)throw Error(r.status===403?'This place is unavailable to this account.':'Could not load this place.')
      const data:View=await r.json()
      if(controller.signal.aborted)return
      if(page>1 && !data.items.length){setPage(1);return}
      setView(data)
    }).catch(e=>{if(!controller.signal.aborted)setError(e.message)}).finally(()=>{if(!controller.signal.aborted)setBusy(false)})
    return ()=>controller.abort()
  },[url,revision,page])
  async function change(action:string,target:number){
    setWorking(true);setError('')
    try{
      const r=await fetch(url,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,target,kind})})
      if(!r.ok)throw Error()
      refresh(v=>v+1)
    }catch{setError('Change could not be confirmed. Refresh to check the current state.')}
    finally{setWorking(false)}
  }
  function select(next:string){
    setTab(next);setCatalog(false);setTerm('');setQ('');setDay('');setPage(1)
  }
  const count=view?.available||0,goal=Math.min(3,count)
  return <section aria-label="Channel place" className="min-h-0 flex-1 overflow-y-auto bg-muted/20">
    <div className="mx-auto max-w-6xl space-y-4 p-3 md:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <button className={button} onClick={back}><ChevronLeft size={15}/>Chat</button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><MapPin size={14}/>{view?view.portal+' / '+view.space:'Channel place'}</div>
          <h2 className="truncate text-xl font-semibold">{view?.name||'Place'}</h2>
        </div>
        <button className={button} aria-label="Refresh place" onClick={()=>refresh(v=>v+1)}><RefreshCw size={15}/></button>
      </div>
      <nav aria-label="Place views" className="flex flex-wrap gap-1">
        {tabs.map(t=><button key={t} aria-pressed={t===tab} onClick={()=>select(t)} className={'rounded-lg px-3 py-2 text-sm font-medium '+(t===tab?'bg-primary text-primary-foreground':'text-muted-foreground hover:bg-muted')}>{t}</button>)}
      </nav>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-w-40 flex-1 items-center gap-2 rounded-lg border border-border bg-background px-3"><Search size={15}/>
          <input aria-label="Search this view" className="w-full min-w-0 bg-transparent py-2 text-sm outline-none" placeholder={published?'Search titles or slugs':'Search names, descriptions or tags'} type="search" value={term} onChange={e=>setTerm(e.target.value)}/></label>
        {published?view?.manage&&<button className={button} onClick={()=>{setCatalog(!catalog);setTerm('');setQ('')}}>{catalog?'Back to linked items':'Link from portal'}</button>:
        <label className="flex items-center gap-2 text-sm"><CalendarDays size={16}/>Day · ET<input aria-label="Activity day" type="date" value={day} onChange={e=>{setDay(e.target.value);setPage(1)}} className="rounded-lg border border-border bg-background p-2"/></label>}
      </div>
      {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
      {busy&&<p role="status" className="text-sm text-muted-foreground">Loading this place…</p>}
      {view&&<>
        {!published&&view.portal==='UAP'&&<a className="text-sm text-primary underline" href="https://uap.spacesangels.com/api/guardian/research">Investigate the latest UAP leads ↗</a>}
        {!published&&!!view.topics?.length&&<div className="flex flex-wrap items-center gap-1.5" aria-label="Visual topics">
          <span className="mr-1 text-xs text-muted-foreground">Channel topics</span>
          {view.topics.map(t=><button key={t.tag} onClick={()=>{const next=q===t.tag?'':t.tag;setTerm(next);setQ(next);setPage(1)}} aria-pressed={q===t.tag} className={'rounded-full border px-2.5 py-1 text-xs '+(q===t.tag?'bg-primary text-primary-foreground':'bg-card hover:bg-muted')}>{t.tag} · {t.n}</button>)}
        </div>}
        {!published&&!!view.similar&&<p className="text-sm text-muted-foreground">
          <button onClick={()=>select('Similar')} className="font-medium text-primary underline">{view.similar} possible copies</button> · Matching size, dimensions and format. Compare the originals before deciding. Nothing is removed.
        </p>}
        {tab==='Inventory'&&<div className="rounded-xl border border-border bg-card p-4">
          <h3 className="font-semibold">First expedition · {Math.min(goal,view.collected||0)} / {goal}</h3>
          <p className="text-sm text-muted-foreground">{!goal?'Share a file in chat to begin.':(view.collected||0)>=goal?'Collection complete. Your saved references are private to you.':'Save up to three finds from this channel. Collecting adds a private reference and leaves the original in place.'}</p>
          {goal>0&&<progress className="mt-3 w-full" value={Math.min(goal,view.collected||0)} max={goal}/>}
          {view.quests?.map(t=><a className="block text-sm underline" href={`/dashboard/guardian/quests#q${t.id}`} key={t.id}>{t.title} ↗</a>)}
        </div>}
        <p className="text-xs text-muted-foreground" aria-live="polite">{published?
          (catalog?'Public portal catalog · Link an item to make it visible here.':'Linked items and public references from recent channel conversations.')+' Up to 48 results.':
          (view.total||0)+' items · Newest first · Eastern time · '+view.undated+' of '+count+' channel files use message time.'}</p>
        {!view.items.length&&<div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          {q||day?'No matches. Clear your search or date.':published?'No links here yet. Share a public URL in this channel.':tab==='Inventory'?'Use Save on a file to start collecting.':'No matching attachments in this channel.'}
        </div>}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {view.items.map(r=><article key={r.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
            <a href={r.url} target="_blank" rel="noopener noreferrer" className="group flex-1">
              {r.mime_type?.startsWith('image/')?<img loading="lazy" className="aspect-[16/10] w-full bg-muted object-cover" src={r.thumb} alt={r.alt||r.filename||''}/>:
                <div className="flex items-center gap-2 px-3 pt-3 text-xs text-muted-foreground"><FileText size={18}/>{r.category||tab} · {published?(r.pinned?'Linked':r.shared?'Shared':'Portal'):r.mime_type}</div>}
              <div className="p-3">
                <h3 className="line-clamp-2 break-words text-sm font-semibold group-hover:underline">{r.title||r.filename||'Attachment'}</h3>
                {(r.event_time||r.stamp)&&<div className="mt-1 text-xs text-muted-foreground">{stamp((r.event_time||r.stamp)!)} {published?'':r.device_time?'· Device':'· Message'}</div>}
                {Number(r.copies)>1&&<p className="text-xs text-amber-600">Compare group {r.family} · {r.copies} files</p>}
                {!!r.tags?.length&&<p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{r.tags.slice(0,4).join(' · ')}</p>}
                {(r.region||r.miles)&&<p className="mt-1 text-xs">Extracted · {r.region} {r.miles&&r.miles+' mi on odometer'}</p>}
              </div>
            </a>
            <div className="flex flex-wrap items-center justify-between gap-1 px-3 pb-3">
              {published?view.manage&&<button disabled={working} className={button} onClick={()=>change(r.pinned?'unpin':'pin',r.id)}>{r.pinned?'Unlink':'Link here'}</button>:<>
                <button className="text-xs font-medium text-primary hover:underline" onClick={()=>jump(String(r.message_id))}>Source message ↗</button>
                <button className={button} disabled={working} aria-pressed={!!r.saved} onClick={()=>change(r.saved?'release':'collect',r.id)}><Bookmark size={14} fill={r.saved?'currentColor':'none'}/>{r.saved?'Unsave':'Save'}</button>
              </>}
            </div>
          </article>)}
        </div>
        {!published&&(view.total||0)>24&&<div className="flex items-center justify-center gap-3">
          <button className={button} disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button>
          <span className="text-sm">{page} / {Math.ceil((view.total||0)/24)}</span>
          <button className={button} disabled={page*24>=(view.total||0)} onClick={()=>setPage(page+1)}>Next</button>
        </div>}
      </>}
    </div>
  </section>
}
