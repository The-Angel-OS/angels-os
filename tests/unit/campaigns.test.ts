import {it,expect,vi} from 'vitest'
import {parseCampaign,state,pick,manageCampaign} from '../../src/services/campaigns'
import {mayIndexPortal} from '../../src/utilities/mayIndexPortal'
vi.mock('../../src/utilities/isPortalClaimed',()=>({isPortalClaimed:async()=>false}))
const base={title:'One',description:'Example',url:'/example',label:'Visit',weight:2}
const config={name:'Test',paused:false,collection:'pages',slug:'home',variants:[base,{...base,title:'Two',weight:1}]}
it('uses weighted turns and skips paused variations',()=>{
 const parsed=parseCampaign(config)
 expect([0,1,2,3].map(i=>pick(parsed,i)?.title)).toEqual(['One','One','Two','One'])
 parsed.variants[0].paused=true
 expect(pick(parsed,1)?.title).toBe('Two')
 parsed.paused=true
 expect(pick(parsed,0)).toBeNull()
})
it('enforces schedules and validates inputs',()=>{
 const c=parseCampaign({...config,starts:'2026-01-01T00:00:00Z',ends:'2026-02-01T00:00:00Z'})
 expect(state(c,Date.parse('2025-12-31'))).toBe('Scheduled')
 expect(state(c,Date.parse('2026-01-01'))).toBe('Active')
 expect(state(c,Date.parse('2026-02-01'))).toBe('Ended')
 for(const patch of [{variants:[]},{variants:[base,base]},{variants:[{...base,weight:0}]},{variants:[{...base,url:'javascript:invalid'}]},{starts:'today'}])expect(()=>parseCampaign({...config,...patch})).toThrow()
})
it('denies nonmembers and combined access for portal managers',async()=>{
 const fake={findByID:async()=>({roles:[]}),find:async()=>({docs:[]}),db:{pool:{}}}
 await expect(manageCampaign(fake as never,50,3,{action:'report'})).rejects.toThrow(/manager/)
 await expect(manageCampaign({...fake,find:async()=>({docs:[{}]})} as never,50,3,{action:'report',all:true})).rejects.toThrow(/administrators/)
})
it('does not opt unrelated tenants into indexing',async()=>{
 expect(await mayIndexPortal({id:50,slug:'hauntedmoon',domain:'hauntedmoon.spacesangels.com'})).toBe(true)
 expect(await mayIndexPortal({id:51,slug:'hauntedmoon',domain:'hauntedmoon.spacesangels.com'})).toBe(false)
})
