'use client'
import React,{useState,useEffect,useRef} from 'react'
import styles from './desk.module.css'
import {variation,type Offer} from '@/services/offerDrafts'
import type {Campaign} from '@/services/campaigns'
type Ad=Campaign['variants'][number]
type Row={tenant:number;portal:string;placement:string;revision:number;config:Campaign;views:number;clicks:number;state:string;metrics:{creative:string;title:string;views:number;clicks:number}[]}
type Report={tenant:number;admin:boolean;campaigns:Row[]}
type Edit=Pick<Row,'placement'|'revision'|'config'>
const rate=(v:number,c:number)=>v?(100*c/v).toFixed(1)+'%':'—'
async function api(data:object){
 const r=await fetch('/api/street-campaigns',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
 const out=await r.json()
 if(!r.ok)throw Error(out.error||'Request failed')
 return out
}
export default function CampaignDesk({products,drafts}:{drafts:Offer[];products:import('@/services/storeShelf').Listing[]}){
 const [report,setReport]=useState<Report>()
 const [all,setAll]=useState(false),[days,setDays]=useState(30),[message,setMessage]=useState('')
 const [busy,setBusy]=useState(false),[edit,setEdit]=useState<Edit>()
 const [slug,setSlug]=useState('home'),[collection,setCollection]=useState<'pages'|'posts'>('pages')
 const [options,setOptions]=useState<{placement:string;sign:Ad}[]>([])
 const seq=useRef(0)
 async function load(){
  const n=++seq.current
  try{const r=await api({action:'report',all,days});if(seq.current===n)setReport(r)}
  catch(e){if(seq.current===n)setMessage((e as Error).message)}
 }
 useEffect(()=>{void load()},[days,all])
 async function run(task:()=>Promise<void>){
  setBusy(true);setMessage('')
  try{await task()}catch(e){setMessage((e as Error).message)}finally{setBusy(false)}
 }
 function change(patch:Partial<Campaign>){if(edit)setEdit({...edit,config:{...edit.config,...patch}})}
 function update(i:number,patch:Partial<Ad>){
  change({variants:edit!.config.variants.map((v,j)=>j===i?{...v,...patch}:v)})
 }
 const rows=report?.campaigns||[]
 const views=rows.reduce((n,r)=>n+r.views,0),clicks=rows.reduce((n,r)=>n+r.clicks,0)
 const config=edit?.config
 function metric(title:string,v:number,c:number,key:string){
  return <tr key={key}><td>{title}</td><td>{v}</td><td>{c}</td><td>{rate(v,c)}</td></tr>
 }
 return <main className={styles.desk}>
 <div className={styles.bar}><div><small>STREET SIGNS</small><h1>Campaigns</h1></div>
 <div className={styles.bar}>
 {report?.admin&&<select aria-label="Portals" value={all?'all':'here'} onChange={e=>{setAll(e.target.value==='all');setEdit(undefined);setOptions([])}}><option value="here">This portal</option><option value="all">All portals</option></select>}
 <select aria-label="Reporting period" value={days} onChange={e=>setDays(+e.target.value)}>{[1,7,30,90,365].map(d=><option key={d} value={d}>{d===1?'Today':d+' days'}</option>)}</select>
 <button onClick={()=>void load()}>Refresh</button></div></div>
 <div className={styles.totals}>{[['Impressions',views],['Clicks',clicks],['Click rate',rate(views,clicks)]].map(([label,value])=><div key={label}>{label}<b>{report?value:'…'}</b></div>)}</div>
 <p>UTC calendar days including today. One impression per display when half the sign enters view or the visitor clicks. Prior versions remain in the totals.</p>
 {all&&<p>Combined results are read only. Open the relevant portal to make changes.</p>}
 <div role="status">{message}</div>
 {!all&&report&&!edit&&<section>
 <div className={styles.bar}><b>Create a campaign</b>
 <select aria-label="Document" value={collection} onChange={e=>{setOptions([]);setCollection(e.target.value as 'pages'|'posts')}}><option value="pages">Page</option><option value="posts">Post</option></select>
 <input aria-label="Document slug" placeholder="Document slug" value={slug} onChange={e=>{setOptions([]);setSlug(e.target.value)}}/>
 <button disabled={busy} onClick={()=>run(async()=>{
  const r=await api({action:'discover',collection,slug})
  const available=r.signs.filter((s:{placement:string})=>!rows.some(x=>x.placement===s.placement))
  setOptions(available)
  if(!available.length)setMessage('No unassigned signs. Ask Leo to place a Street Sign here first, or edit the existing campaign.')
 })}>Find signs</button></div>
 {options.map(s=><button key={s.placement} onClick={()=>{setEdit({placement:s.placement,revision:0,config:{name:s.sign.title,collection,slug,paused:true,starts:null,ends:null,variants:[{...s.sign,weight:1}]}});setOptions([])}}>{s.sign.title}</button>)}
 </section>}
 {edit&&config&&!all&&<form onSubmit={e=>{e.preventDefault();void run(async()=>{
  await api({action:'save',...edit});setEdit(undefined);setMessage('Campaign saved.');await load()
 })}}>
 <h2>{edit.revision?'Edit campaign':'New campaign'} · {config.slug}</h2>
 <label>Name<input required maxLength={90} value={config.name} onChange={e=>change({name:e.target.value})}/></label>
 <div className={styles.bar}>
 {(['starts','ends'] as const).map(k=><label key={k}>{k==='starts'?'Start':'End'} (UTC)<input type="datetime-local" value={config[k]?.slice(0,16)||''} onChange={e=>change({[k]:e.target.value?e.target.value+':00Z':null})}/></label>)}
 <label><input type="checkbox" checked={config.paused} onChange={e=>change({paused:e.target.checked})}/> Pause campaign</label></div>
 <p>Weight sets relative frequency. With weights 2 and 1, the first variation gets two of every three loads. Outside the schedule this placement stays hidden.</p>
 {config.variants.map((v,i)=><fieldset key={i}><legend>Variation {i+1}</legend>
 {drafts.map(d=>{
 const offer=variation(d,products.map(p=>p.slug))
 return offer?<button type="button" key={d.id} onClick={()=>change({paused:true,variants:config.variants.map((row,j)=>i===j?{...row,...offer}:row)})}>Preview paused · {d.headline}</button>:null
 })}
 {products.length?<label>Shop this portal<select value="" onChange={e=>{
 const item=products.find(p=>p.slug===e.target.value)
 if(item)update(i,{title:item.title.slice(0,90),description:'See details and availability in our shop.',label:'View product',url:'/products/'+item.slug,kind:'house'})
 }}><option value="">Fill from a published product…</option>{products.map(p=><option key={p.slug} value={p.slug}>{p.title}</option>)}</select></label>:<p>No eligible products to feature.</p>}
 {(['title','description','label','url'] as const).map(k=><label key={k}>{({title:'Headline',description:'Copy',label:'Button',url:'Destination'})[k]}<input required value={v[k]} onChange={e=>update(i,{[k]:e.target.value})}/></label>)}
 <div className={styles.bar}>
 <label>Disclosure<select value={v.kind} onChange={e=>update(i,{kind:e.target.value as Ad['kind']})}>{['house','affiliate','sponsored'].map(x=><option key={x}>{x}</option>)}</select></label>
 <label>Artwork<select value={v.theme} onChange={e=>update(i,{theme:e.target.value as Ad['theme']})}>{['classic','coast','lunar'].map(x=><option key={x}>{x}</option>)}</select></label>
 <label>Weight<input type="number" min={1} max={20} required value={v.weight} onChange={e=>update(i,{weight:+e.target.value})}/></label>
 <label><input type="checkbox" checked={v.paused} onChange={e=>update(i,{paused:e.target.checked})}/> Pause variation</label>
 {config.variants.length>1&&<button type="button" onClick={()=>change({variants:config.variants.filter((_,j)=>i!==j)})}>Remove</button>}</div>
 </fieldset>)}
 <div className={styles.bar}>
 <button type="button" disabled={config.variants.length>=8} onClick={()=>change({variants:[...config.variants,{...config.variants[0],title:'',description:'',url:'',label:'',weight:1,paused:false}]})}>Add variation</button>
 <button type="button" onClick={()=>setEdit(undefined)}>Cancel</button><button disabled={busy} className={styles.primary}>Save campaign</button></div>
 <div role="status">{message}</div></form>}
 {rows.map(r=><section key={r.tenant+':'+r.placement}>
 <div className={styles.bar}><div><small>{r.portal} · {r.config.slug} · {r.state}</small><h2>{r.config.name}</h2></div>
 {!all&&!edit&&r.tenant===report?.tenant&&<div className={styles.bar}>
 <button disabled={busy} onClick={()=>{setEdit({placement:r.placement,revision:r.revision,config:r.config});setMessage('');window.scrollTo(0,0)}}>Edit</button>
 <button disabled={busy} onClick={()=>run(async()=>{await api({action:r.config.paused?'resume':'pause',placement:r.placement,revision:r.revision});await load()})}>{r.config.paused?'Resume':'Pause'}</button></div>}</div>
 <div className={styles.scroll}><table><thead><tr><th>Variation</th><th>Views</th><th>Clicks</th><th>CTR</th></tr></thead>
 <tbody>{r.config.variants.map(v=>{const m=r.metrics.find(x=>x.creative===v.key);return metric(v.title+(v.paused?' (paused)':' · ×'+v.weight),m?.views||0,m?.clicks||0,v.key)})}
 {r.metrics.filter(m=>!r.config.variants.some(v=>v.key===m.creative)).map(m=>metric(m.title+' (previous)',m.views,m.clicks,m.creative))}</tbody>
 <tfoot>{metric('Total',r.views,r.clicks,'total')}</tfoot></table></div>
 </section>)}
 </main>
}
