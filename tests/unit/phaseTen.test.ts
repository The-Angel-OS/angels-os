import {it,expect,vi} from 'vitest'
import {assess,researchAlerts} from '@/services/researchSignals'
vi.mock('@/services/fieldNotes',()=>({fieldNotes:async()=>[]}))
it('never treats similarity or different publishers as independent confirmation',()=>{
 expect(assess({publisher:'A',origin_publisher:'B',similarity:.93})).toMatchObject({relationship:'Different channels',confidence:'Independence unverified',relevance:'Strong topic match'})
 expect(assess({publisher:'A',origin_publisher:'A'}).confidence).toBe('Low independent support')
 expect(assess({}).relationship).toBe('Publisher unknown')
})
it('identifies repeated wording even across channels',()=>{
 const original='Crews built the new platform at the western edge of the reservoir'
 expect(assess({original,excerpt:original.toUpperCase(),publisher:'a',origin_publisher:'b'}).relationship).toBe('Repeated wording')
})
it('uses owner-only flagship queries, no sensitive content and stable delivery IDs',async()=>{
 const query=vi.fn(async()=>({rows:[{clip:9,found_at:new Date(5000),title:'private',watch:'private'}]}))
 const payload:any={db:{pool:{query}}}
 const host='www.spacesangels.com',since=new Date(1000).toISOString()
 for(const [h,admin] of [[host,false],['mlb.spacesangels.com',true]] as const){
  expect(await researchAlerts(payload,3,1,h,since,admin)).toEqual([])
 }
 expect(query).not.toHaveBeenCalled()
 const feed=await researchAlerts(payload,3,1,host,since,true)
 expect(query).toHaveBeenCalledWith(expect.stringContaining('f.owner_id=$1'),[3])
 expect(feed[0].id).toBe('case-3-9')
 expect(JSON.stringify(feed)).not.toContain('private')
 expect(await researchAlerts(payload,3,1,host,new Date(5000).toISOString(),true)).toEqual([])
})
