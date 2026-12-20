import {it,expect,vi,afterEach} from 'vitest'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {modules} from '@/services/guardianSource'
import {prepareBundle,recordProposal} from '@/services/guardianLedger'
import {schedule,cadence,scanSQL,findingsSQL} from '@/services/researchWatch'
import base from '@/services/guardianSnapshot.json'

const edits=[{path:modules[1],before:'input.length > 1100',after:'input.length > 1150'},
 {path:modules[3],before:'return shortMatch[1]',after:'return /* test */ shortMatch[1]'}]
function lab(fail=false){
 vi.stubEnv('GUARDIAN_REVIEW_KEY','test')
 vi.stubGlobal('fetch',vi.fn(async(url:string,init:any)=>{
   if(init.method==='GET')return new Response(readFileSync(modules.find(p=>url.endsWith(p))!,'utf8').replaceAll('\r\n','\n'))
   return Response.json({revision:base.revision,engine:'quickjs',reviewRequired:true,
     status:fail&&JSON.parse(init.body).path===modules[1]?'failed':'passed'})
 }))
}
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()})
it('creates one applicable patch independent of file order',async()=>{
 lab()
 const patch=await prepareBundle({edits})
 expect(patch.digest).toEqual((await prepareBundle({edits:[...edits].reverse()})).digest)
 expect(patch.applied).toBe(false)
 expect(patch.status).toBe('passed')
 expect(patch.tests).toHaveLength(2)
 execFileSync('git',['apply','--check','--ignore-space-change','-'],{input:patch.diff})
})
it('blocks the whole patch when one control fails',async()=>{
 lab(true)
 expect((await prepareBundle({edits})).status).toBe('failed')
})
it('rejects duplicate modules, unlisted paths and oversized requests before fetch',async()=>{
 lab()
 for(const values of [[],[edits[0]],Array(6).fill(edits[0]),[edits[0],edits[0]],[edits[1],{...edits[0],path:'.env'}]]){
  await expect(prepareBundle({edits:values})).rejects.toThrow()
 }
 await expect(recordProposal({} as any,{action:'bundle',edits},{roles:[]})).rejects.toThrow()
 expect(fetch).not.toHaveBeenCalled()
})
it('bounds recurring scans and scopes schedules to the case owner',async()=>{
 const query=vi.fn(async()=>({rows:[]}))
 const payload:any={db:{pool:{query}}}
 expect(['off','daily','weekly'].map(cadence)).toEqual([0,1,7])
 expect(await schedule(payload,7,new URLSearchParams({frequency:'hourly'}))).toBe(false)
 expect(query).not.toHaveBeenCalled()
 expect(await schedule(payload,7,new URLSearchParams({frequency:'weekly',day:'2026-12-20'}))).toBe(false)
 expect(query).toHaveBeenCalledWith(expect.stringContaining('owner_id=$1'),[7,'2026-12-20',7])
 expect(scanSQL).toContain('FOR UPDATE SKIP LOCKED')
 expect(findingsSQL).toContain("p.access='public'")
})
