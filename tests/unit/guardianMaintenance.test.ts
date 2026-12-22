import {it,expect,vi,afterEach} from 'vitest'
import {readFileSync} from 'node:fs'
import {daily,latest,maintenance} from '@/services/guardianMaintenance'
import {guardianReview,modules} from '@/services/guardianReview'
import base from '@/services/guardianSnapshot.json'
import {getJsonSetting,setSetting} from '@/services/SettingService'
vi.mock('@/services/SettingService',()=>({getJsonSetting:vi.fn(),setSetting:vi.fn()}))
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.clearAllMocks()})
it('requires an operator credential for manual maintenance',async()=>{
  expect((await maintenance({headers:new Headers()} as any)).status).toBe(401)
})
it('requires a positive and negative control per module and flags unavailable evidence',async()=>{
  vi.stubEnv('GUARDIAN_REVIEW_KEY','test')
  vi.stubGlobal('fetch',vi.fn(async(url:string,opts:any)=>{
    if(opts.method==='GET'){
      const path=modules.find(m=>url.endsWith(m))!
      if(path===modules[4])throw Error('offline')
      return new Response(readFileSync(path,'utf8').replaceAll('\r\n','\n'))
    }
    const {path,after}=JSON.parse(opts.body)
    const status=after.includes('/* check */')||path===modules[3]?'passed':'failed'
    return Response.json({status,revision:base.revision,reviewRequired:true,engine:'quickjs'})
  }))
  const result=await daily({} as any)
  expect(result.healthy).toBe(false)
  expect(result.checks.map(c=>c.status)).toEqual(['verified','verified','verified','investigate','unavailable'])
  expect(vi.mocked(setSetting).mock.calls[0][4]).toEqual({isPrivate:true})
  vi.mocked(getJsonSetting).mockResolvedValue({...result,at:'2001-01-01'})
  expect((await latest({} as any))?.stale).toBe(true)
})
it('briefing restricts history to the requested module and omits patch text',async()=>{
 const query=vi.fn().mockResolvedValue({rows:[{id:'example',decision:'rejected',diff:'hidden'}]})
 const payload:any={findByID:async()=>({roles:['super_admin']}),db:{pool:{query}}}
 const input={action:'briefing',path:modules[2]}
 expect(await guardianReview(payload,input,{roles:['admin'],userId:1})).toMatch(/^Error/)
 expect(query).not.toHaveBeenCalled()
 const result=await guardianReview(payload,input,{roles:['super_admin'],userId:1})
 expect(result).toContain('rejected')
 expect(result).not.toContain('hidden')
 expect(query.mock.calls[0][1]).toEqual([input.path])
})

it('separates stale reports, missing evidence and negative control failures',async()=>{
 const {nextCheck}=await import('@/services/guardianMaintenance')
 expect(nextCheck({status:'verified'},true)).toContain('Refresh')
 expect(nextCheck({status:'unavailable'},false)).toContain('connection')
 expect(nextCheck({status:'investigate',control:'failed'},false)).toContain('baseline')
 expect(nextCheck({status:'investigate',control:'passed',regression:'passed'},false)).toContain('negative control')
 expect(nextCheck({status:'verified',control:'passed',regression:'failed'},false)).toContain('expected')
})
