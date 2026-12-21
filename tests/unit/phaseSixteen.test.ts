import { it, expect, vi } from 'vitest'
import { publicCommunity, publicNote } from '../../src/services/publicCommunity'
import type { Payload } from 'payload'

const scope = {tenant:5, space:6, channel:590}
const row = {tenant:5, space:6, channelRef:590, channel:'main', status:'active', messageType:'user',
  visibility:'tenant', createdAt:'2026-12-22T00:00:00.000Z', author:{email:'hidden'}, metadata:{secret:true},
  content:{text:'[public] Hello!', attachments:['hidden']}}

it('exposes only opted-in text and time',()=>{
  expect(publicNote(row,scope)).toEqual([{text:'Hello!',date:row.createdAt}])
})
it.each([{tenant:1},{space:1},{channelRef:1},{channel:'family'},{channelRef:null},
  {messageType:'system'},{status:'archived'},{visibility:'private'},{visibility:'network'},
  {createdAt:'2026-12-01'},{createdAt:'invalid'},{content:{text:'Hello!'}},
  {content:{text:'[public] '}},{content:{text:'[public] '+'x'.repeat(1201)}}])('omits %j',change=>{
  expect(publicNote({...row,...change},scope)).toEqual([])
})
it('requires one unambiguous host, space and channel',async()=>{
  for(const level of [0,1,2]){
    const find=vi.fn()
    for(let i=0;i<level;i++)find.mockResolvedValueOnce({docs:[{id:i+1}]})
    find.mockResolvedValueOnce({docs:[{id:6},{id:7}]})
    expect(await publicCommunity({find} as unknown as Payload,'example.org')).toBeNull()
    expect(find).toHaveBeenCalledTimes(level+1)
  }
})
it('reads only the resolved native community channel and caps results',async()=>{
  const find=vi.fn().mockResolvedValueOnce({docs:[{id:5,name:'Example'}]})
    .mockResolvedValueOnce({docs:[{id:6}]}).mockResolvedValueOnce({docs:[{id:590}]})
    .mockResolvedValueOnce({docs:Array(30).fill(row)})
  const result=await publicCommunity({find} as unknown as Payload,'example.org')
  expect(find.mock.calls[0][0].where.domain.equals).toBe('example.org')
  expect(find.mock.calls[1][0].where).toMatchObject({tenant:{equals:5},visibility:{equals:'community'},isSystem:{equals:false}})
  expect(find.mock.calls[2][0].where).toMatchObject({space:{equals:6},source:{equals:'native'},type:{equals:'general'}})
  expect(find.mock.calls[3][0].where.channelRef.equals).toBe(590)
  expect(result?.notes).toHaveLength(20)
})
