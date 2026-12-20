import {expect,it,vi} from 'vitest'
import {hiddenTabs,setTabs} from '@/components/ChatControl/channelTabsConfig'
import {stage,engineeringContext,engineeringHTML} from '@/services/engineeringQueue'
import base from '@/services/guardianSnapshot.json'
import {automaticDispatch} from '@/services/continuity'
const note=vi.hoisted(()=>({day:new Date().toISOString().slice(0,10),motif:'star chart',primary:{watch:'https://www.youtube.com/watch?v=12345678901'},comparison:{watch:'https://www.youtube.com/watch?v=12345678902'},question:'When?'}))
vi.mock('@/services/fieldNotes',()=>({fieldNotes:async()=>[note],promptFor:()=> 'Fiction'}))
it('retains existing widgets and never hides Chat or unknown tabs',()=>{
 const before=[{type:'inventory',config:{size:4},position:0}]
 const next=setTabs(before,['chat','notes','foreign','notes'])
 expect(hiddenTabs(next)).toEqual(['notes'])
 expect(setTabs(next,[])).toEqual(before)
 expect(hiddenTabs(null)).toEqual([])
 expect(()=>setTabs({},[])).toThrow()
})
const row={id:'abc',module_path:'<script>',revision:base.revision,test_status:'passed',decision:null,created_at:new Date()}
it('preserves manual control over tested patches',()=>{
 expect(stage(row)).toBe('Awaiting human review')
 expect(stage({...row,revision:'old'})).toContain('Retest')
 expect(stage({...row,test_status:'failed'})).toBe('Needs repair')
 expect(stage({...row,decision:'approved'})).toContain('manual')
 expect(stage({...row,decision:'rejected'})).toBe('Rejected')
})
it('limits private context by requester and role and escapes dashboard paths',async()=>{
 const query=vi.fn(async()=>({rows:[row]}))
 const payload:any={db:{pool:{query}},findByID:vi.fn().mockResolvedValueOnce({roles:[]}).mockResolvedValueOnce({roles:['super_admin']})}
 expect(await engineeringContext(payload,1)).toBe('')
 expect(query).not.toHaveBeenCalled()
 expect(await engineeringContext(payload,2)).toContain('Awaiting human review')
 expect(query).toHaveBeenCalledWith(expect.stringContaining('requester=$1'),[2])
 expect(await engineeringHTML(payload)).toContain('&lt;script&gt;')
})
it('creates only a draft in Haunted Moon and skips occupied slots',async()=>{
 const query=vi.fn(async()=>({rows:[{}]}))
 const create=vi.fn(async()=>({id:55,_status:'draft'}))
 const find=vi.fn().mockResolvedValueOnce({totalDocs:0}).mockResolvedValueOnce({totalDocs:1,docs:[{_status:'published'}]})
 const payload:any={db:{pool:{query}},create,find}
 expect(await automaticDispatch(payload)).toBe(true)
 expect(create).toHaveBeenCalledWith(expect.objectContaining({draft:true,data:expect.objectContaining({tenant:50,_status:'draft'})}))
 expect(JSON.stringify(create.mock.calls)).toContain('UAP passage')
 expect(await automaticDispatch(payload)).toBe(false)
 note.day='2020-01-01'
 expect(await automaticDispatch(payload)).toBe(false)
 expect(create).toHaveBeenCalledTimes(1)
})
