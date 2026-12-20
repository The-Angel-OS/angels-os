import {it,expect,vi} from 'vitest'
import {rankIssues,preparePR,intakeHTML} from '@/services/issueIntake'
import {shortlist} from '@/services/researchRank'
import {feedback,ratings} from '@/services/editorFeedback'
import {bridge} from '@/services/guardianBridge'
import {sha256} from '@/services/guardianSource'
const item={number:5,title:'<img> issue',state:'open',updated_at:'2026-10-10',labels:[{name:'priority: high'}]}
const feed={items:rankIssues([item]),at:new Date().toISOString()}
function fixture(){
 const query=vi.fn().mockResolvedValue({rows:[]})
 const find=vi.fn().mockResolvedValue({docs:[{settingValue:JSON.stringify(feed)}]})
 const payload:any={db:{pool:{query}},find,findByID:async()=>({roles:['super_admin']})}
 return {payload,query,find}
}
it('prioritizes open issues and escapes untrusted titles',async()=>{
 expect(rankIssues([item,{...item,number:6,labels:[{name:'priority: critical'}]},{...item,state:'closed'},{...item,pull_request:{}}]).map(i=>i.number)).toEqual([6,5])
 const {payload}=fixture()
 const html=await intakeHTML(payload,[])
 expect(html).toContain('&lt;img&gt;')
 expect(html).not.toContain('<img>')
})
it('refuses stale issues and unreviewed or modified patches',async()=>{
 const {payload,query,find}=fixture()
 const form=new URLSearchParams({issue:'5'})
 expect(await preparePR(payload,form)).toContain('Draft only')
 form.set('review','12345678-1234-1234-1234-123456789012')
 expect(await preparePR(payload,form)).toBeNull()
 expect(query.mock.calls[0][0]).toContain("decision='approved' AND test_status='passed' AND revision=$2")
 query.mockResolvedValueOnce({rows:[{diff:'test',digest:'different'}]})
 expect(await preparePR(payload,form)).toBeNull()
 query.mockResolvedValueOnce({rows:[{diff:'test',digest:sha256('test'),module_path:'module',revision:'verified'}]})
 expect(await preparePR(payload,form)).toContain('Candidate patch')
 find.mockResolvedValueOnce({docs:[{settingValue:JSON.stringify({...feed,at:'2001-01-01'})}]})
 expect(await preparePR(payload,form)).toBeNull()
})
it('keeps mobile results scoped to the flagship, owner and live role',async()=>{
 const {payload,query}=fixture()
 const req:any={payload,user:{collection:'users',id:4,roles:['super_admin']},method:'GET',headers:new Headers({host:'www.spacesangels.com'}),url:'https://www.spacesangels.com/api/guardian/bridge?format=mobile'}
 const res=await bridge(req)
 expect(res.status).toBe(200)
 expect(res.headers.get('Cache-Control')).toContain('no-store')
 expect(await res.text()).not.toContain('img')
 expect(query.mock.calls[0][1]).toEqual([4])
 req.headers.set('host','uap.spacesangels.com')
 expect((await bridge(req)).status).toBe(403)
 req.headers.set('host','www.spacesangels.com')
 payload.findByID=async()=>({roles:[]})
 expect((await bridge(req)).status).toBe(403)
})
it('scores overlap separately from feedback and never boosts an ineligible clip',()=>{
 const a={video:'abcdefghijk',channel:'A',slug:'report',content:'UFO radar sighting',start_sec:1,end_sec:40,evidence:true,published_on:new Date(),score:.7}
 const b={...a,video:'aaaaaaaaaaa',score:.73}
 const eligible=new Set([a.video,b.video])
 expect(shortlist([a,b],eligible)[0].novelty).toBe(30)
 expect(shortlist([a,b],eligible,{[a.video]:'covered'})[0].novelty).toBe(27)
 expect(shortlist([a,b],eligible,{[b.video]:'useful'})[0].novelty).toBe(27)
 expect(shortlist([{...a,score:.82}],eligible,{[a.video]:'useful'})).toHaveLength(0)
})
it('resets only a recorded editorial choice and keeps it private',async()=>{
 const {payload,find}=fixture()
 find.mockResolvedValue({docs:[{id:9,settingName:'abcdefghijk',settingValue:'covered'}]})
 payload.update=vi.fn()
 expect(await ratings(payload)).toEqual({abcdefghijk:'covered'})
 expect(await feedback(payload,new URLSearchParams({video:'abcdefghijk',vote:'clear'}))).toBe(true)
 expect(payload.update.mock.calls[0][0].data).toMatchObject({tenant:46,isPrivate:true,settingValue:'clear'})
 expect(await feedback(payload,new URLSearchParams({video:'bad',vote:'useful'}))).toBe(false)
})
