import {describe,it,expect} from 'vitest'
import {shortlist} from '../../src/services/researchRank'
import {openForReport} from '../../src/services/missions'

const clip={video:'abcdefghijk',channel:'A',slug:'report',content:'A radar sighting — Original report',start_sec:32,end_sec:75,evidence:true,published_on:new Date(),score:.72}
describe('Research desk',()=>{
 const liked=new Set([clip.video])
 it('requires eligible IDs, archived comparisons and an overlapping transcript',()=>{
  expect(shortlist([clip],new Set())).toEqual([])
  for(const change of [{evidence:false},{score:null},{score:.8},{start_sec:-1},{content:'New merchandise'}])expect(shortlist([{...clip,...change}],liked)).toEqual([])
 })
 it('retains one lead per source and lens with exact timestamp',()=>{
  const other={...clip,video:'bbbbbbbbbbb',channel:'B'}
  const results=shortlist([clip,other,{...clip,content:'Witness to a UFO'}],new Set([...liked,other.video]))
  expect(results).toHaveLength(1)
  expect(results[0].watch).toContain('t=32s')
 })
})
describe('Written quests',()=>{
 const q={status:'posted'} as any
 it('checks dates, evidence and reward terms',()=>{
  expect(openForReport(q)).toBe(true)
  expect(openForReport({...q,payout:{amount:10,type:'fixed',paymentMethod:'angel_token'}})).toBe(true)
  for(const change of [{status:'draft'},{requirements:{expiresAt:'2020-03-02'}},{requirements:{teamSize:2}},{evidenceRequirements:[{type:'photo'}]},{payout:{amount:50,paymentMethod:'stripe'}}])expect(openForReport({...q,...change})).toBe(false)
 })
})
import {missions} from '../../src/services/missions'

describe('Member quest flow',()=>{
 it('checks portal, membership, revisions and report ownership without granting an award',async()=>{
  let member=true, record:any=null, locked=true
  let balance=0
  const quest={id:7,title:'Watch',status:'posted',updatedAt:'rev',tenant:46,
    payout:{type:'fixed',paymentMethod:'angel_token',amount:10}}
  const db={query:async(sql:string)=>{
    if(sql.includes('tenant_memberships'))return {rows:member?[{id:46,name:'UAP'}]:[]}
    return {rows:record?[{quest_id:7,mine:5,members:1}]:[]}
  },connect:async()=>({query:async()=>({rows:[{locked}]}),release(){}})}
  const req:any={url:'https://uap.spacesangels.com/api/guardian/quests',method:'GET',user:{id:9,collection:'users'},
    headers:new Headers({host:'uap.spacesangels.com',origin:'https://uap.spacesangels.com','sec-fetch-site':'same-origin','content-type':'application/x-www-form-urlencoded'}),
    payload:{db:{pool:db},find:async({collection}:any)=>({docs:collection==='wallets'?[{balance}]:collection==='quests'?[quest]:record?[record]:[]}),
      create:async({data}:any)=>{record={...data,id:5}},update:async({data}:any)=>{record={...record,...data}}}}
  const call=async()=>await missions(req) as Response
  expect(await (await call()).text()).toContain('Sponsor funding needs review')
  balance=10
  expect(await (await call()).text()).toContain('Join quest')
  req.method='POST'
  req.text=async()=>'action=accept&id=7&revision=rev&status=approved&participant=88'
  balance=9
  expect((await call()).status).toBe(409)
  expect(record).toBeNull()
  balance=10
  member=false;expect((await call()).status).toBe(403)
  member=true;locked=false;expect((await call()).status).toBe(409)
  locked=true;quest.updatedAt='new';expect((await call()).status).toBe(409)
  quest.updatedAt='rev';expect((await call()).status).toBe(303)
  expect(record).toMatchObject({status:'accepted',tenant:46,participant:9})
  expect((await call()).status).toBe(409)
  balance=0 // A participant can still provide evidence after sponsor funds change.
  req.text=async()=>'action=submit&id=7&revision=rev&report=observed&status=paid'
  expect((await call()).status).toBe(303)
  expect(record.status).toBe('submitted')
  expect(record.evidence[0].text).toBe('observed')
  expect((await call()).status).toBe(409)
 })
})
