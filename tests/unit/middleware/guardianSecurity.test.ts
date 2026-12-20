import { beforeEach, it, expect, vi } from 'vitest'
import { deliver,validSignal } from '@/services/guardianSecurity'
import { alertHost,stamp,protectedChannels } from '@/middleware/guardianRelay'
const host='hauntedmoon.spacesangels.com'
const row={tenant_id:50,space_id:129,channel_id:970,channel_slug:'hm-guardian',domain:host}
const event=()=>({host,count:8,at:Date.now()})
const query=vi.fn()
const create=vi.fn()
const findByID=vi.fn()
const db={db:{pool:{query}},findByID,create} as never
beforeEach(()=>{
 vi.resetAllMocks()
 query.mockResolvedValue({rows:[]}).mockResolvedValueOnce({rows:[row]})
 findByID.mockResolvedValueOnce({domain:host,status:'active'}).mockResolvedValueOnce({tenant:50,visibility:'private'}).mockResolvedValueOnce({tenant:50,space:129,slug:'hm-guardian'})
})
it('normalizes only the main apex and valid portal hosts',()=>{
 expect(alertHost('spacesangels.com')).toBe('www.spacesangels.com')
 expect(alertHost('example.invalid')).toBeNull()
 expect(alertHost(host)).toBe(host)
})
it('excludes Guardian from general feeds',()=>{
 expect(protectedChannels).toEqual(expect.arrayContaining(['aos-guardian','cc-guardian','hm-guardian','guardian-security']))
})
it('binds the signature to the message',async()=>{
 expect(await stamp('a','test')).not.toBe(await stamp('b','test'))
})
it('ignores expired signals and invalid counts',()=>{
 expect(validSignal({...event(),at:0})).toBe(false)
 for (const count of [0,1,7,9,-1,3.5]) expect(validSignal({...event(),count})).toBe(false)
})
it('reports once and suppresses concurrent duplicates',async()=>{
 const results=await Promise.all([deliver(db,event()),deliver(db,event())])
 expect(results.sort()).toEqual(['delivered','suppressed'])
 expect(create).toHaveBeenCalledTimes(1)
 expect(create.mock.calls[0][0].data).toMatchObject({tenant:50,space:129,channelRef:970,channel:'hm-guardian',messageType:'ai_agent'})
})
it.each([{tenant:5,visibility:'private'},{tenant:50,visibility:'public'}])('rejects untrusted rooms %o',async room=>{
 findByID.mockReset().mockResolvedValueOnce({domain:host,status:'active'}).mockResolvedValueOnce(room).mockResolvedValueOnce({tenant:50,space:129,slug:'hm-guardian'})
 await expect(deliver(db,event())).rejects.toThrow()
 expect(create).not.toHaveBeenCalled()
})
it('releases the lease when the write fails',async()=>{
 create.mockRejectedValueOnce(Error('write failed'))
 await expect(deliver(db,event())).rejects.toThrow()
 expect(query.mock.calls[1][0]).toContain('lease_until=NULL')
})
