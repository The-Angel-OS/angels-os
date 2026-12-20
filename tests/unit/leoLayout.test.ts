import { describe, it, expect, vi } from 'vitest'
import { editLayout, planLayout } from '../../src/utilities/leoLayout'

const rows = [{id:'abc',blockType:'content',columns:[{text:'Keep me'}]}, {id:'def',blockType:'gallery'}, {id:'ghi',blockType:'video'}]
const types = [{slug:'archive',fields:[]},{slug:'video',fields:[{name:'url',type:'text'}]}]
const plan = (data:Record<string,unknown>) => planLayout(rows,data,types)

describe('Leo block editing',()=>{
  it('appends recent posts with unfiltered post settings',()=>{
    const result=plan({layoutAction:'add',blockType:'recentPosts'})
    expect(result.slice(0,3)).toEqual(rows)
    expect(result[3]).toMatchObject({blockType:'archive',columns:'3',relationTo:'posts',categories:[],limit:6})
    expect(rows).toHaveLength(3)
  })
  it('uses the document registry and cannot inject an id',()=>{
    expect(plan({layoutAction:'add',blockType:'video',position:2,blockData:{url:'example'}})[1]).toEqual({blockType:'video',url:'example'})
    expect(()=>plan({layoutAction:'add',blockType:'bogus'})).toThrow()
    expect(()=>plan({layoutAction:'add',blockType:'video',blockData:{id:'abc'}})).toThrow()
  })
  it('moves in every direction without altering data',()=>{
    for(const [direction,index] of [['up',0],['down',2],['top',0],['bottom',2]] as const)
      expect(plan({layoutAction:'move',blockId:'def',direction})[index]).toBe(rows[1])
    expect(plan({layoutAction:'move',blockId:'abc',position:3})[2]).toBe(rows[0])
    expect(()=>plan({layoutAction:'move',blockId:'abc',direction:'up'})).toThrow()
  })
  it('requires an exact permutation',()=>{
    expect(plan({layoutAction:'reorder',blockOrder:['ghi','abc','def']})).toEqual([rows[2],rows[0],rows[1]])
    for(const blockOrder of [['abc','def'],['abc','abc','ghi'],['abc','def','xyz']])
      expect(()=>plan({layoutAction:'reorder',blockOrder})).toThrow()
  })
  for(const collection of ['posts','pages'] as const) it('preserves status and checks identity, scope, access and version for '+collection,async()=>{
    const doc={id:8,tenant:7,layout:rows,updatedAt:'v1',_status:collection==='posts'?'draft':'published'}
    const update=vi.fn(async ({data})=>({...doc,...data}))
    const payload={collections:{[collection]:{config:{flattenedFields:[{name:'layout',type:'blocks',blocks:types}]}}},
      find:async()=>({docs:[doc]}),findByID:async({collection:c}:{collection:string})=>c==='users'?{id:9}:doc,update}
    const ctx={tenantId:7,userId:9}
    const edit=(input:Record<string,unknown>,caller=ctx)=>editLayout(payload as never,collection,{pageId:8,postId:8,...input},caller)
    expect(JSON.parse(await edit({layoutAction:'inspect'})).blocks).toHaveLength(3)
    const move={layoutAction:'move',blockId:'ghi',position:1,layoutVersion:'v1'}
    expect(await edit({...move,layoutVersion:'stale'})).toMatch(/^Error/)
    expect(await edit(move,{...ctx,tenantId:8})).toMatch(/^Error/)
    expect(await edit(move,{...ctx,userId:0})).toMatch(/^Error/)
    expect(update).not.toHaveBeenCalled()
    expect(await edit(move)).toContain('refresh_page')
    expect(update).toHaveBeenCalledWith(expect.objectContaining({id:8,overrideAccess:false,overrideLock:false,
      draft:collection==='posts',data:{_status:doc._status,layout:[rows[2],rows[0],rows[1]]}}))
  })
})
