import {expect,it,vi} from 'vitest'
import {caseContext,follow,evidenceURL,draftDispatch,queueDispatch,deskHTML} from '../../src/services/continuity'
import {openForReport,crew} from '../../src/services/missions'
const data=vi.hoisted(()=>({day:new Date().toISOString().slice(0,10),primary:{watch:'https://www.youtube.com/watch?v=12345678901'},question:'Compare?',motif:'stars'}))
vi.mock('../../src/services/fieldNotes',()=>({fieldNotes:async()=>[data],promptFor:()=> 'Fiction'}))
function fake(rows:any[]=[]){
 const query=vi.fn(async(_sql:string,_args?:any[])=>({rows}))
 const payload:any={db:{pool:{query}},find:async()=>({totalDocs:0}),create:vi.fn(async()=>({id:19,_status:'draft'}))}
 return {payload,query}
}
it('rejects script schemes and credentials',()=>{
 for(const link of ['javascript:alert(1)','http://example.com','https://user:pass@example.com','bad'])expect(evidenceURL(link)).toBeNull()
 expect(evidenceURL('https://example.org')).toBe('https://example.org/')
})
it('scopes appends to the owner and rejects bad links before writing',async()=>{
 const {payload,query}=fake([{}])
 const form=new URLSearchParams({day:data.day,action:'evidence',status:'waiting',source:'javascript:a',body:'Finding'})
 expect(await follow(payload,7,form)).toBe(false)
 expect(query).not.toHaveBeenCalled()
 form.delete('source')
 expect(await follow(payload,7,form)).toBe(true)
 expect(query).toHaveBeenCalledWith(expect.stringContaining('owner_id=$1 AND day=$2'),[7,data.day,'waiting','Finding',''])
})
it('keeps closed evidence out of personal context',async()=>{
 const {payload}=fake([{state:'closed',question:'secret'},{state:'open',entries:[{note:'latest'}]}])
 const result=await caseContext(payload,7)
 expect(result).toContain('latest')
 expect(result).not.toContain('secret')
})
it('escapes evidence in the desk',async()=>{
 const {payload}=fake([{state:'closed',entries:[{note:'<script>'}]}])
 expect(await deskHTML(payload,7,[])).toContain('&lt;script&gt;')
})
it('queues once per date and requires a claim before creating a draft',async()=>{
 const {payload,query}=fake()
 expect(await queueDispatch(payload)).toBe(false)
 expect(query.mock.calls[0][0]).toContain('ON CONFLICT(day) DO NOTHING')
 expect(await draftDispatch(payload,7,new URLSearchParams({day:data.day,story:'Fiction'}))).toBe(false)
 expect(payload.create).not.toHaveBeenCalled()
})
it('creates only an explicitly edited draft in Episode 4',async()=>{
 const {payload}=fake([{}])
 expect(await draftDispatch(payload,7,new URLSearchParams({day:data.day,story:'Fiction'}))).toBe(true)
 expect(payload.create).toHaveBeenCalledWith(expect.objectContaining({draft:true,data:expect.objectContaining({_status:'draft',tenant:50})}))
})
it('limits crews to small fixed individual awards',()=>{
 const q:any={status:'posted',metadata:{collaborative:true},requirements:{maxParticipants:4},payout:{amount:10,type:'fixed',paymentMethod:'angel_token'}}
 expect(crew(q)&&openForReport(q)).toBe(true)
 for(const cap of [1,51,2.5])expect(openForReport({...q,requirements:{maxParticipants:cap}})).toBe(false)
 expect(openForReport({...q,payout:null})).toBe(false)
})
