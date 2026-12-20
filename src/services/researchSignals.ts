import type {Payload} from 'payload'
import {pool} from './guardianTurn'
import {findingsSQL} from './researchWatch'
import {fieldNotes} from './fieldNotes'

function phrases(text:string){
 const words=text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.slice(0,400)??[]
 return new Set(words.slice(3).map((_,i)=>words.slice(i,i+4).join(' ')))
}
export function assess(row:{original?:string;excerpt?:string;publisher?:string;origin_publisher?:string;similarity?:number|null}){
 const a=phrases(row.original||''),b=phrases(row.excerpt||'')
 const common=[...a].filter(x=>b.has(x)).length
 const repeats=common>=5&&common/Math.min(a.size,b.size)>=.3
 const same=!!row.publisher&&row.publisher===row.origin_publisher
 const relationship=repeats?'Repeated wording':same?'Same channel':row.publisher&&row.origin_publisher?'Different channels':'Publisher unknown'
 const score=row.similarity
 const relevance=typeof score==='number'&&Number.isFinite(score)?(score>=.8?'Strong':score>=.62?'Moderate':'Weak')+' topic match':'Unscored'
 const question=repeats?'Which earlier record did both speakers quote?':same?'Can a dated record outside this channel confirm or contradict the account?':'Do both accounts depend on the same photograph, wire story or witness?'
 return {relationship,relevance,confidence:same||repeats?'Low independent support':'Independence unverified',question}
}
export async function researchAlerts(payload:Payload,owner:number,tenant:number,host:string,since:string,admin:boolean){
 const after=Date.parse(since)
 if(!Number.isFinite(after)||after>=Date.now())return []
 const alerts=[]
 if(admin&&tenant===1&&['www.spacesangels.com','spacesangels.com'].includes(host)){
   const {rows}=await pool(payload).query(findingsSQL,[owner])
   const fresh=rows.filter(r=>Date.parse(r.found_at)>after)
   if(fresh.length)alerts.push({
    id:'case-'+owner+'-'+fresh[0].clip,kind:'owner-alert' as const,priority:'normal' as const,
    title:'Guardian investigation',message:'A new lead is ready. Open the Captain’s briefing to review its source.',
    deepLink:'/',source:'guardian-watch',tenantId:tenant,createdAt:new Date(fresh[0].found_at).toISOString()
   })
 }
 if([1,45,46,50].includes(tenant)){
   const [latest]=await fieldNotes(payload)
   if(latest){
     const createdAt=latest.createdAt||latest.day+'T00:00:00.000Z'
     if(Date.parse(createdAt)>after)alerts.push({
      id:'field-'+tenant+'-'+latest.day,kind:'owner-alert' as const,priority:'normal' as const,
      title:'New field note',message:'Open Field notes on Home to check the reference.',
      deepLink:'/',source:'guardian-field',tenantId:tenant,createdAt
     })
   }
 }
 return alerts
}
