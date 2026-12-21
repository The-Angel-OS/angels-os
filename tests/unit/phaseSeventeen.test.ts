import {it,expect,vi} from 'vitest'
import type {PoolClient} from 'pg'
import {ensureHome,homeSlug,lookupHome,syncDestination,personalSync} from '../../src/services/myNimue'

const good={id:83,visibility:'private',is_main:false,is_system:false}
const owner={tenant_id:5,user_id:3,status:'active',role:'space_admin'}
function txWith(members:unknown[],homes:unknown[]=[good]){
 const query=vi.fn(async(sql:string)=>({rows:sql.includes('from spaces')?homes:sql.includes('from space_memberships')?members:
   sql.includes('from channels')?[{tenant_id:5,type:'general',source:'native'}]:[]}))
 return {query} as unknown as PoolClient
}
it('isolates accounts and portals even when space labels match',()=>{
 expect(new Set([homeSlug(1,3),homeSlug(5,3),homeSlug(5,15)]).size).toBe(3)
 expect(()=>homeSlug(1,NaN)).toThrow()
})
it('reuses a verified home without duplicate inserts',async()=>{
 const tx=txWith([owner])
 expect(await ensureHome(tx,5,3)).toBe(83)
 expect(tx.query).toHaveBeenCalledTimes(6)
})
it('provisions a private space with three named channels',async()=>{
 const query=vi.fn(async(sql:string,_args:unknown[])=>({rows:sql.includes('insert into spaces')?[good]:sql.includes('from space_memberships')?[owner]:[]}))
 expect(await ensureHome({query} as unknown as PoolClient,5,3)).toBe(83)
 expect(query.mock.calls.filter(c=>c[0].includes('insert into channels')).map(c=>c[1][3])).toEqual(['photos','receipts','screenshots'])
})
it('rejects stale, shared, foreign and ambiguous spaces',async()=>{
 for(const members of [[],[owner,owner],[{...owner,user_id:7}],[{...owner,status:'left'}]]){
   await expect(ensureHome(txWith(members),5,3)).rejects.toThrow()
 }
 await expect(ensureHome(txWith([owner],[good,good]),5,3)).rejects.toThrow()
 await expect(ensureHome(txWith([owner],[{...good,visibility:'community'}]),5,3)).rejects.toThrow()
})
it('upgrades only the matching legacy or current destination',async()=>{
 const fake={db:{pool:{connect:vi.fn(),query:async(sql:string)=>({rows:sql.includes('ai-bus')?[{id:18}]:[{id:83,valid:true}]})}}} as never
 expect(await syncDestination(fake,5,3,18)).toBe(83)
 expect(await syncDestination(fake,5,3,83)).toBe(83)
 expect(await syncDestination(fake,5,3,99)).toBeNull()
})
it('blocks visitors and invalid grants',async()=>{
 expect((await personalSync({} as never)).status).toBe(401)
 const fake={db:{pool:{connect:vi.fn(),query:async()=>({rows:[{id:83,valid:false}]})}}} as never
 await expect(lookupHome(fake,5,3)).rejects.toThrow()
})
