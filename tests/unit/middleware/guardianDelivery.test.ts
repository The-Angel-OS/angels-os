import { vi,it,expect,afterEach } from 'vitest'
import { POST } from '@/app/api/guardian-burst/route'
import { relayBurst } from '@/middleware/guardianRelay'
import { deliver } from '@/services/guardianSecurity'
vi.mock('payload',()=>({getPayload: async()=>({})}))
vi.mock('@payload-config',()=>({default:{}}))
vi.mock('@/services/guardianSecurity',async(original)=>({
 ...await original<typeof import('@/services/guardianSecurity')>(),deliver:vi.fn(async()=>'delivered')
}))
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.clearAllMocks()})
it('sends a signed one-worker observation through the route',async()=>{
 vi.stubEnv('PAYLOAD_SECRET','temporary-test-only-'.repeat(3))
 const sender=vi.fn(async(url:string,init:RequestInit)=>{
   const request=new Request(url,init)
   request.headers.set('content-length',String(String(init.body).length))
   return POST(request)
 })
 vi.stubGlobal('fetch',sender)
 await relayBurst('spacesangels.com',8)
 expect(sender).toHaveBeenCalledTimes(1)
 expect(deliver).toHaveBeenCalledWith({},expect.objectContaining({host:'www.spacesangels.com',count:8}))
})
it('does not process an unsigned request',async()=>{
 vi.stubEnv('PAYLOAD_SECRET','temporary-test-only-'.repeat(3))
 expect((await POST(new Request('http://localhost',{method:'POST',body:'{}'}))).status).toBe(403)
 expect(deliver).not.toHaveBeenCalled()
})
