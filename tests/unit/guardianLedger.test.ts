import {it,expect,vi,afterEach} from 'vitest'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {readSource,patchFor,sha256,modules} from '@/services/guardianSource'
import {reviewPage,renderReview,recordProposal} from '@/services/guardianLedger'
import base from '@/services/guardianSnapshot.json'
const path=modules[1]
const source=readFileSync(path,'utf8').replaceAll('\r\n','\n')
const edit={path,before:'input.length > 1100',after:'input.length > 1150'}
const admin={userId:3,roles:['super_admin'],tenantId:1}
const db={findByID:async()=>({roles:admin.roles}),db:{pool:{query:vi.fn(async()=>({rows:[]}))}}} as any
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();vi.clearAllMocks()})
it('reads only the pinned GitHub source and fails closed on drift',async()=>{
 const get=vi.fn().mockResolvedValueOnce(new Response(source)).mockResolvedValueOnce(new Response(source+'x'))
 vi.stubGlobal('fetch',get)
 await expect(readSource('../.env')).rejects.toThrow()
 expect(get).not.toHaveBeenCalled()
 const pinned=await readSource(path)
 expect(pinned.sha256).toBe(sha256(source))
 expect(get.mock.calls[0][0]).toBe('https://raw.githubusercontent.com/The-Angel-OS/angels-os/'+base.revision+'/'+path)
 await expect(readSource(path)).rejects.toThrow()
})
it('generates an applicable diff without modifying source',()=>{
 const patch=patchFor(source,edit)
 expect(patch).toContain(edit.after)
 execFileSync('git',['apply','--check','--ignore-space-change','-'],{input:patch})
 expect(()=>patchFor(source,{...edit,before:'return "critical"'})).toThrow()
 expect(()=>patchFor(source,{...edit,after:'x\nnew line'})).toThrow()
 expect(()=>patchFor(source,{...edit,before:'return '})).toThrow()
})
it('records a regression with review required and no auto-approval',async()=>{
 vi.stubEnv('GUARDIAN_REVIEW_KEY','test')
 vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(new Response(source)).mockResolvedValueOnce(Response.json({revision:base.revision,engine:'quickjs',reviewRequired:true,status:'failed'})))
 const row=await recordProposal(db,edit,admin)
 expect(row.applied).toBe(false)
 expect(db.db.pool.query.mock.calls[0][0]).toContain('digest=$3')
 expect(db.db.pool.query.mock.calls[1][0]).toContain('INSERT INTO guardian_patch_reviews')
 expect(db.db.pool.query.mock.calls[1][1].at(-1)).toBe('failed')
 expect(row.reviewUrl).toContain(row.id)
 const html=renderReview([{...row,diff:'<script>',test_status:'failed',created_at:new Date()} as any])
 expect(html).not.toContain('<script>')
 expect(html).not.toContain('Approve for manual')
})
it('denies anonymous, cross-site and stale review attempts',async()=>{
 const req:any={method:'POST',payload:db,headers:new Headers()}
 expect((await reviewPage(req)).status).toBe(403)
 req.user={id:3,collection:'payload-mcp-api-keys',roles:admin.roles}
 expect((await reviewPage({...req,method:'GET'})).status).toBe(403)
 req.user={id:3,collection:'users',roles:admin.roles}
 expect((await reviewPage({...req,method:'GET'})).status).toBe(200)
 db.db.pool.query.mockClear()
 expect((await reviewPage(req)).status).toBe(403)
 req.headers=new Headers({origin:'https://www.spacesangels.com','sec-fetch-site':'same-origin','content-type':'application/x-www-form-urlencoded'})
 req.text=async()=>new URLSearchParams({decision:'approved',digest:'a'.repeat(64),id:'11111111-1111-1111-1111-111111111111'}).toString()
 expect((await reviewPage(req)).status).toBe(409)
 expect(db.db.pool.query.mock.calls[0][0]).toContain('decision IS NULL')
})
