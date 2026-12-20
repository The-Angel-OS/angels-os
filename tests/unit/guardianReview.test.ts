import {expect,it,vi,afterEach} from 'vitest'
import {guardianReview,runLab,validateEdit,guardianHealth,modules} from '@/services/guardianReview'
import {selectToolsForUser} from '@/utilities/leoToolSelection'
import {standingFor} from '@/utilities/leoToolStanding'
import base from '@/services/guardianSnapshot.json'
const edit={action:'test',path:modules[1],before:'return "critical"',after:'return "low"'}
const admin={userId:3,tenantId:1,roles:['super_admin']}
const db={findByID:vi.fn(async()=>({roles:['super_admin']}))} as any
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.clearAllMocks()})
it('keeps the lab off non-super-admin menus and checks the current user',async()=>{
  expect(standingFor('guardian_review')).toBe('platform')
  for(const roles of [undefined,[],['tenant_admin'],['admin'],['customer']]){
    expect(selectToolsForUser([{name:'guardian_review'}],roles)).toHaveLength(0)
    expect(await guardianReview(db,edit,{...admin,roles})).toMatch(/^Error/)
  }
  expect(db.findByID).not.toHaveBeenCalled()
  db.findByID.mockResolvedValueOnce({roles:['customer']})
  expect(await guardianReview(db,edit,admin)).toMatch(/^Error/)
  expect(await guardianReview(db,{...edit,action:'snapshot'},admin)).toContain('leoTaskTier')
})
it('rejects unknown paths, ambiguous replacements, no-ops and oversized edits',()=>{
  for(const patch of [{path:'../.env'},{before:'return '},{after:edit.before},{after:'x'.repeat(4097)}])
    expect(()=>validateEdit({...edit,...patch})).toThrow()
})
it('requires a pinned response and sends only edit fields',async()=>{
  vi.stubEnv('GUARDIAN_REVIEW_KEY','test-only')
  const answer={engine:'quickjs',revision:base.revision,status:'failed',reviewRequired:true}
  const mock=vi.fn().mockResolvedValueOnce(Response.json(answer)).mockResolvedValueOnce(Response.json({...answer,revision:'other'}))
  vi.stubGlobal('fetch',mock)
  expect(await runLab({...edit,extra:'private'})).toMatchObject({status:'failed',applied:false})
  expect(JSON.parse(mock.mock.calls[0][1].body)).toEqual(validateEdit(edit))
  expect(mock.mock.calls[0][1].redirect).toBe('error')
  await expect(runLab(edit)).rejects.toThrow()
})
it('blocks anonymous monitoring',async()=>{
  const res=await guardianHealth({headers:new Headers()} as any)
  expect(res.status).toBe(401)
})
