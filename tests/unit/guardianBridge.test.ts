import {it,expect,vi} from 'vitest'
import {guardTurn,resolveModule,personalContext} from '@/services/guardianTurn'
import {bridge,validDay} from '@/services/guardianBridge'
import {shorts} from '@/services/guardianBriefing'
import {computeEmbedUrl} from '@/utilities/computeEmbedUrl'
import {signedUploadKey,uploadOwner} from '@/services/uploadOwner'
import {folderPage} from '@/services/mediaFolders'
import {readFileSync} from 'node:fs'
import {transpileModule,ModuleKind} from 'typescript'
import {runInNewContext} from 'node:vm'

it('keeps persistent notes out of shared channels and other accounts',async()=>{
  const query=vi.fn().mockResolvedValueOnce({rows:[]})
  const payload:any={db:{pool:{query}}}
  expect(await personalContext(payload,3,18,'general')).toBe('')
  expect(await personalContext(payload,3,18,'dm-4-leo')).toBe('')
  expect(query).not.toHaveBeenCalled()
  expect(await personalContext(payload,3,18,'dm-3-leo')).toBe('')
  expect(query.mock.calls[0][0]).toContain('NOT EXISTS')
})
it('blocks unverified sessions and rejects invalid calendar days',async()=>{
  expect((await bridge({} as any)).status).toBe(403)
  expect(validDay('2026-02-29')).toBe(false)
  expect(validDay('2028-02-29')).toBe(true)
})
it('normalizes known names only and coalesces a repeated Guardian call within a turn',async()=>{
  expect(resolveModule('../leoRouting.ts')).toBeUndefined()
  const run=vi.fn().mockResolvedValue('Error: unavailable')
  const guarded=guardTurn(run)
  const ctx:any={userId:3,roles:['super_admin'],payload:{db:{pool:{query:vi.fn()}}}}
  await guarded('guardian_review',{path:'leoRouting',action:'test'},ctx)
  expect(await guarded('guardian_review',{path:'src/utilities/leoRouting.ts',action:'test'},ctx)).toContain('Repeated request')
  expect(run).toHaveBeenCalledTimes(1)
  await guarded('another',{},ctx)
  await guarded('another',{},ctx)
  expect(run).toHaveBeenCalledTimes(3)
})
it('scopes media queries to the authenticated portal, author and requested page',async()=>{
  const query=vi.fn().mockResolvedValue({rows:[{total:1,ids:[7]}]})
  const find=vi.fn().mockResolvedValue({docs:[{id:7}]})
  const result=await folderPage({db:{pool:{query}},find} as any,{user:4,tenant:5,folder:'receipts',day:'',limit:24,page:1,type:'image',q:'shop'})
  expect(result.docs).toEqual([{id:7}])
  expect(query.mock.calls[0][1]).toEqual([5,4,'receipts',null,'shop','image',24,0])
  expect(find.mock.calls[0][0].where.and[0].tenant.equals).toBe(5)
})
it('binds camera objects to the authenticated issuer and accepts unsigned legacy keys without guessing',()=>{
  const secret='fixture-only'
  const key=signedUploadKey('IMG_ab-123.jpg',3,5,secret)
  expect(uploadOwner(key,3,5,secret)).toBe(3)
  expect(uploadOwner(key,7,5,secret)).toBeNull()
  expect(uploadOwner(key,3,1,secret)).toBeNull()
  expect(uploadOwner('old.jpg',3,1,secret)).toBeUndefined()
})
it('tests the fixed repository Shorts suggestion without executing chat input',()=>{
  const url='https://www.youtube.com/shorts/Abc12345_-x'
  expect(computeEmbedUrl(url).provider).not.toBe('youtube')
  const code=readFileSync(shorts.path,'utf8').replace(shorts.before,shorts.after)
  const js=transpileModule(code,{compilerOptions:{module:ModuleKind.CommonJS}}).outputText
  const api:any={}
  runInNewContext(js,{exports:api},{timeout:1000})
  for(const path of ['shorts/','embed/','watch?v=']){
    expect(api.computeEmbedUrl('https://www.youtube.com/'+path+'Abc12345_-x').videoId).toBe('Abc12345_-x')
  }
})
