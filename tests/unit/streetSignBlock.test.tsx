import React from 'react'
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { StreetSign, Shown } from '../../src/blocks/StreetSign/StreetSign'
import { planLayout, editLayout } from '../../src/utilities/leoLayout'
import { readSign, signData, signRow } from '../../src/utilities/streetSignBlock'
import { buildStreetSigns,clearLocalSignsCache } from '../../src/utilities/streetSigns'

const sign={title:'A walk',description:'Take a walk',label:'Walk',url:'/walk',theme:'lunar'}
const types=[{slug:'content',fields:[]}]
const row={id:'a',blockType:'content'}
const add={layoutAction:'add',blockType:'streetSign',position:1,blockData:sign}
const cfg={layoutAction:'configure',blockType:'streetSign',blockId:'b',blockData:{paused:true,title:'Revised'}}
describe('Street Signs',()=>{
 it('adds, configures, pauses and moves without replacing neighboring blocks',()=>{
  const next=planLayout([row],add,types)
  expect(next[1]).toBe(row)
  expect(readSign(next[0])).toMatchObject(sign)
  next[0].id='b'
  const changed=planLayout(next,cfg,types)
  expect(changed[0].id).toBe('b')
  expect(readSign(changed[0])).toMatchObject({...sign,paused:true,title:'Revised'})
  expect(planLayout(changed,{layoutAction:'move',blockId:'b',direction:'bottom'},types)[1]).toBe(changed[0])
  expect(()=>planLayout(changed,add,types)).toThrow()
  expect(()=>planLayout(changed,{...cfg,blockId:'a'},types)).toThrow()
 })
 it('rejects invalid URLs and malformed signs',()=>{
  for(const url of ['javascript:alert(1)','//wrong','http://wrong','https://user:pass@example.org','/\\outside','data:test'])
    expect(()=>signRow({...sign,url})).toThrow()
  expect(readSign({...signRow(sign),columns:[]})).toBeNull()
  expect(()=>signData({...sign,kind:'unknown'})).toThrow()
 })
 it('labels and qualifies paid links while leaving house links clean',()=>{
  expect(renderToStaticMarkup(<StreetSign placement="abc" sign={signData(sign)}/>)).toBe('')
  for(const kind of ['house','sponsored','affiliate']){
   const html=renderToStaticMarkup(<Shown placement="abc" sign={signData({...sign,kind})}/>)
   expect(html.includes('sponsored nofollow')).toBe(kind!=='house')
   expect(html.includes('commission')).toBe(kind==='affiliate')
  }
 })
 it('caches each portal and global result independently',async()=>{
  clearLocalSignsCache()
  const find=vi.fn(async()=>({docs:[],totalDocs:1}))
  for(const tenant of [50,5,undefined,50,5]) await buildStreetSigns({find} as never,tenant)
  expect(find).toHaveBeenCalledTimes(3)
 })
 for(const collection of ['pages','posts'] as const) it('runs Leo on '+collection,async()=>{
  const doc={id:3,layout:[row],tenant:5,_status:'draft',updatedAt:'now'}
  const update=vi.fn(async({data})=>({...doc,...data}))
  const db={collections:{[collection]:{config:{flattenedFields:[{name:'layout',type:'blocks',blocks:types}]}}},
   find:async()=>({docs:[doc]}),findByID:async()=>doc,update}
  const call=(input:Record<string,unknown>)=>editLayout(db as never,collection,{pageId:3,postId:3,...input},{userId:1,tenantId:5})
  expect(JSON.parse(await call({...add,layoutAction:'inspect'})).available).toContain('streetSign')
  expect(await call({...add,layoutVersion:'old'})).toContain('Error')
  expect(await call({...add,layoutVersion:'now'})).toContain('streetSign')
  expect(update).toHaveBeenCalledTimes(1)
  expect(update).toHaveBeenCalledWith(expect.objectContaining({draft:true,overrideAccess:false}))
 })
})
