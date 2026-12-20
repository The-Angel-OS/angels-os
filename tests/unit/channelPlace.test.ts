import {it,expect,vi} from 'vitest'
import {placeHandler,localReference,change,dayOK,browse} from '@/services/channelPlace'
import {inspectPlaces} from '@/services/placeAudit'
import {setSetting} from '@/services/SettingService'
vi.mock('@/services/SettingService',()=>({setSetting:vi.fn()}))
const domain='www.spacesangels.com'
const place={id:12,space:9,user:34,tenant:7,slug:'general',domain}
it('only recognizes same-portal public route shapes',()=>{
  expect(localReference('/posts/hello',domain)).toBe('posts/hello')
  expect(localReference('https://'+domain+'/products/cup?ref=a',domain)).toBe('products/cup')
  expect(localReference('/news',domain)).toBe('pages/news')
  for(const v of ['https://other.test/posts/hello','//other.test/secret','javascript:alert(1)','/dashboard/media','https://www.spacesangels.com.evil.test/test'])expect(localReference(v,domain)).toBeNull()
})
it('keeps DM, anonymous and unauthorized channel reads out of Place',async()=>{
 const find=vi.fn().mockResolvedValueOnce({docs:[]}).mockResolvedValueOnce({docs:[{id:12,type:'dm',slug:'dm-x'}]})
 const req:any={url:'https://'+domain+'/api/guardian/place?id=12&space=9',payload:{find}}
 expect((await placeHandler(req)).status).toBe(403)
 req.user={id:34,collection:'users'}
 expect((await placeHandler(req)).status).toBe(403)
 expect((await placeHandler(req)).status).toBe(403)
 expect(find.mock.calls[0][0]).toMatchObject({overrideAccess:false,user:req.user,where:{and:[{id:{equals:12}},{space:{equals:9}}]}})
})
it('prevents cross-site actions and unauthorized publication changes',async()=>{
 const query=vi.fn().mockResolvedValue({rows:[{id:7,domain}]})
 const req:any={url:'https://'+domain+'/api/guardian/place?id=12&space=9',user:{id:34,collection:'users'},method:'POST',headers:new Headers({origin:'https://example.org'}),payload:{find:async()=>({docs:[{id:12,type:'general',slug:'general'}]}),db:{pool:{query}}}}
 expect((await placeHandler(req)).status).toBe(403)
 query.mockClear()
 expect(await change({query},place,'pin','posts',7,false)).toBe(false)
 expect(await change({query},place,'unpin','unsupported',7,true)).toBe(false)
 expect(query).not.toHaveBeenCalled()
})
it('binds author, stable channel, space and tenant across filters and pagination',async()=>{
 const query=vi.fn().mockResolvedValue({rows:[{total:1}]})
 await browse({query},place,'Gallery','2026-12-19','sunset',2)
 const [sql,args]=query.mock.calls[0]
 expect(args).toEqual([12,9,7,'general',34,'Gallery','2026-12-19','sunset',24])
 expect(sql).toContain('m.channel_ref_id=$1')
 expect(sql).toContain('m.author_id=$5')
 expect(sql).toContain('f.tenant_id=$3')
 expect(dayOK('2026-02-29')).toBe(false)
 expect(dayOK('2028-02-29')).toBe(true)
})
it('records aggregate evidence privately',async()=>{
 const query=vi.fn().mockResolvedValue({rows:[{unmatched:1,unverified:8,missing:0,untimed:3}]})
 await inspectPlaces({db:{pool:{query}}} as any)
 expect(vi.mocked(setSetting).mock.calls[0][4]).toEqual({isPrivate:true})
})
