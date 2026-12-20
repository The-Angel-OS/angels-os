import {describe,it,expect} from 'vitest'
import {choose,fieldNotes,promptFor} from '../../src/services/fieldNotes'
const prior={day:'2026-12-20',mlb:1,uap:null,video:'https://www.youtube.com/watch?v=ABCDEFGHIJK',motif:'moon',other:null}
describe('Daily archive',()=>{
 it('skips recent topics and previously featured videos',()=>{
  const candidates=[{id:2,video_url:prior.video,motif:'solar'},{id:3,video_url:'new',motif:'moon'}]
  expect(choose(candidates,[prior])).toBeUndefined()
  expect(choose([...candidates,{id:4,video_url:'other',motif:'crater'}],[prior])?.id).toBe(4)
  expect(promptFor('star chart')).toContain('archivist')
 })
 it('fails closed for changed or unpublished sources',async()=>{
  const row={id:1,tenant_id:45,video_url:prior.video,slug:'sample',start_sec:14,title:'Test'}
  let rows=[row]
  const payload={find:async()=>({docs:[{settingValue:JSON.stringify([prior])}]}),db:{pool:{query:async()=>({rows})}}} as any
  expect((await fieldNotes(payload))[0].primary.watch).toContain('&t=14s')
  rows=[{...row,tenant_id:46}]
  expect(await fieldNotes(payload)).toEqual([])
  rows=[]
  expect(await fieldNotes(payload)).toEqual([])
 })
})

import {pulse} from '../../src/services/fieldNotes'
it('serves only a known portal and never emits arbitrary tenant fields',async()=>{
 const req={headers:new Headers({host:'outside.example'}),payload:{db:{pool:{query:async()=>({rows:[{name:'Cruisin',secret:'hidden',slug:null}]})}}}} as any
 expect((await pulse(req) as Response).status).toBe(404)
 req.headers.set('host','clearwater-cruisin.spacesangels.com')
 const data=await (await pulse(req) as Response).json()
 expect(data.portal).toBe('Cruisin')
 expect(data.secret).toBeUndefined()
 expect(data.lead).toBeNull()
})
