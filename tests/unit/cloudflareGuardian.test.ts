import { afterEach, expect, it, vi } from 'vitest'
import { collect, interval, query, summary, windowEnd } from '../../src/services/cloudflareCollector'
import { syncCloudflare } from '../../src/services/cloudflareGuardian'
const end=Date.parse('2026-12-17T06:00:00Z'), host='hauntedmoon.spacesangels.com'
const credentials={zone:'a'.repeat(32),token:'fixture'}
const item={host,datetime:new Date(end-1000).toISOString(),action:'block',source:'ratelimit'}
const response=(events:unknown[])=>Response.json({data:{viewer:{zones:[{firewallEventsAdaptive:events}]}}})
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})
it('waits for data to settle',()=>{
 expect(interval).toBe(3600000)
 expect(windowEnd(end+3599999)).toBe(end)
 expect(windowEnd(end+299999)).toBe(end-interval)
 expect(windowEnd(end+300000)).toBe(end)
})
it('avoids visitor fields and paid aggregation',()=>{
 expect(query).not.toMatch(/clientIP|userAgent|rayName|Path|Query|AdaptiveGroups/)
})
it('separates hosts, challenges, and the two aliases of the platform',async()=>{
 const events=[item,{...item,action:'managed_challenge'},{...item,action:'allow'},{...item,action:'challengeSolved'},
 {...item,host:'spacesangels.com'},{...item,host:'www.spacesangels.com'},{...item,host:'unknown.example'},
 {...item,datetime:new Date(end).toISOString()}]
 const {totals}=await collect(credentials,end,async()=>response(events))
 expect(totals.size).toBe(2)
 expect(totals.get(host)).toEqual({blocked:1,rateLimited:1,challenged:1})
 expect(totals.get('www.spacesangels.com')?.blocked).toBe(2)
 expect(summary(host,end,totals.get(host)!,true)).toContain('Sampled')
})
it('bounds split requests and flags truncation',async()=>{
 const {calls,limited,totals}=await collect(credentials,end,async()=>response(Array(1000).fill(item)))
 expect(calls).toBe(7); expect(limited).toBe(true); expect(totals.get(host)?.blocked).toBe(1000)
})
it('fails closed on provider errors without reflecting their contents',async()=>{
 await expect(collect(credentials,end,async()=>Response.json({errors:[{message:'do not echo'}]}))).rejects.toThrow('query unavailable')
 await expect(collect(credentials,end,async()=>new Response('',{status:429}))).rejects.toThrow('HTTP 429')
})
it('stays idle without configuration',async()=>{
 vi.stubEnv('CLOUDFLARE_ANALYTICS_TOKEN','')
 expect((await syncCloudflare({} as never)).state).toBe('configuration-required')
})
function fixture(mode:string){
 vi.stubEnv('CLOUDFLARE_ZONE_ID',credentials.zone);vi.stubEnv('CLOUDFLARE_ANALYTICS_TOKEN',credentials.token)
 vi.stubGlobal('fetch',vi.fn(async()=>response([item,{...item,host:'other.spacesangels.com'}])))
 const db={db:{pool:{query:vi.fn(async(sql:string)=>{
   if(sql.includes('RETURNING completed_until'))return {rows:mode==='busy'?[]:[{completed_until:null}]}
   if(sql.includes('FROM guardian_security_routes'))return {rows:[{domain:host,tenant_id:50,channel_id:970,space_id:129,channel_slug:'hm-guardian'}]}
   if(sql.includes('FROM messages'))return {rows:mode==='duplicate'?[{}]:[]}
   return {rows:[{}]}
 })}},logger:{info:vi.fn(),warn:vi.fn()},create:vi.fn(),findByID:vi.fn()
 .mockResolvedValueOnce({domain:host,status:'active'})
 .mockResolvedValueOnce({tenant:50,visibility:mode==='public'?'public':'private'})
 .mockResolvedValueOnce({tenant:mode==='wrong'?5:50,space:129,slug:'hm-guardian'})}
 return db
}
it('delivers a portal-only summary and no unassigned data',async()=>{
 const db=fixture('ok')
 expect(await syncCloudflare(db as never,end+300000)).toMatchObject({delivered:1,unassigned:1})
 const data=db.create.mock.calls[0][0].data
 expect(data).toMatchObject({tenant:50,channelRef:970,space:129,metadata:{guardian:{source:'cloudflare'}}})
 expect(data.content.text).not.toContain('other.spacesangels.com')
})
it.each(['duplicate','busy','public','wrong'])('prevents delivery for %s',async mode=>{
 const db=fixture(mode);await syncCloudflare(db as never,end+300000)
 expect(db.create).not.toHaveBeenCalled()
})
it('releases failed batches without advancing the cursor',async()=>{
 const db=fixture('ok');db.create.mockRejectedValueOnce(Error('offline'))
 await expect(syncCloudflare(db as never,end+300000)).rejects.toThrow('offline')
 expect(db.db.pool.query.mock.calls.some(([sql])=>sql.includes('SET completed_until='))).toBe(false)
 expect(db.db.pool.query.mock.calls.at(-1)?.[0]).toContain('claim=NULL')
})
