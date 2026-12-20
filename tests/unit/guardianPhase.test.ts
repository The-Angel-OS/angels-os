import { expect, it, vi } from 'vitest'
import { editorialOrigin } from '@/utilities/editorialOrigin'
import { isOpenSite,ownsSyncTarget,portalDirectory,sourceEvidence,isSyncChannel } from '@/services/portalDirectory'
import { searchRequest,seoReport } from '@/services/guardianSeo'
vi.mock('@/services/SettingService',()=>({setSetting:vi.fn()}))
const site={id:45,slug:'mlb',domain:'mlb.spacesangels.com',status:'active'}
it('consolidates only editorial aliases',()=>{
  for (const prefix of ['','platform.']) expect(editorialOrigin('https://'+prefix+'spacesangels.com')).toBe('https://www.spacesangels.com')
  for (const h of ['mlb.spacesangels.com','spacesangels.com.example']) expect(editorialOrigin('https://'+h)).toBe('https://'+h)
})
it('never derives sync permission from public access or inactive membership',()=>{
  expect(isOpenSite(site)).toBe(true)
  expect(isOpenSite({...site,status:'paused'})).toBe(false)
  expect(ownsSyncTarget(site,3)).toBe(false)
  expect(ownsSyncTarget(site,3,'tenant_member')).toBe(true)
  expect(ownsSyncTarget(site,7,'tenant_admin')).toBe(false)
  expect(ownsSyncTarget({...site,id:123},7,'tenant_manager')).toBe(false)
  expect(ownsSyncTarget({...site,id:123},7,'tenant_admin')).toBe(true)
})
it('filters community channel collisions',async()=>{
  const data:any={'tenant-memberships':[{tenant:45,role:'tenant_member'}],tenants:[site],
    spaces:[{id:8,slug:'ai-bus',visibility:'private'},{id:9,visibility:'community'}],channels:[{slug:'photos',space:9}]}
  const payload={auth:async()=>({user:{id:3}}),find:async({collection}:any)=>({docs:data[collection]})}
  const r=await portalDirectory({payload,url:'https://www.spacesangels.com/api/nimue/portals?target=45'} as never)
  expect((await r.json()).channels.map((c:any)=>c.spaceId)).toEqual([8,8,8])
})
it('requests a complete week and protects internal reports',async()=>{
  expect(searchRequest(Date.UTC(2026,11,19))).toMatchObject({startDate:'2026-12-09',endDate:'2026-12-15'})
  expect((await seoReport({headers:new Headers()} as never)).status).toBe(401)
})

it('honors each Clearwater identity only on the permitted site with active ownership',()=>{
  const cc={...site,id:5,slug:'clearwater-cruisin',domain:'clearwater-cruisin.spacesangels.com'}
  for(const uid of [3,15,145]){
    expect(ownsSyncTarget(cc,uid,'tenant_admin')).toBe(true)
    expect(ownsSyncTarget(cc,uid,'tenant_member')).toBe(false)
    expect(ownsSyncTarget({...cc,domain:'other.example'},uid,'tenant_admin')).toBe(false)
    expect(ownsSyncTarget(site,uid,'tenant_member')).toBe(uid===3 || uid===145)
  }
})
it('keeps private messages and operations out of sync targets',()=>{
  for(const slug of ['dm-15-leo','errors','catch-all','scheduler','node:x','../photos']) expect(isSyncChannel(slug)).toBe(false)
  for(const slug of ['photos','screenshots','receipts','junkdrawer','trip-2026']) expect(isSyncChannel(slug)).toBe(true)
})
it('distinguishes file time from capture time and screenshot provenance',()=>{
  const stamp='2026-12-19T12:30:00.000Z'
  expect(sourceEvidence('Nimue screenshot added '+stamp)).toEqual({sourceKind:'screenshot',sourceTime:stamp,sourceClock:'added'})
  expect(sourceEvidence('Nimue photo taken '+stamp)).toMatchObject({sourceClock:'taken'})
  expect(sourceEvidence('Nimue Android')).toEqual({})
})
