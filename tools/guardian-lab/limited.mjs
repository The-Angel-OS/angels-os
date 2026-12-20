import { DurableObject } from 'cloudflare:workers'
import wasmModule from './engine.wasm'
import variant from '@jitl/quickjs-wasmfile-release-sync'
import {newQuickJSWASMModuleFromVariant,newVariant} from 'quickjs-emscripten-core'
import {propose,paths} from './policy.mjs'
import sources from './sources.json'

// Retain the existing namespace without allowing any container operations.
export class Lab extends DurableObject {}
const work={published:true,publicAccess:true,canonical:{origin:'https://home/'},searchVisibility:'full'}
const cases = [
  ['editorialOrigin', [
    [['https://spacesangels.com'],'https://www.spacesangels.com'],
    [['https://platform.spacesangels.com'],'https://www.spacesangels.com'],
    [['https://www.spacesangels.com'],'https://www.spacesangels.com'],
    [['https://mlb.spacesangels.com'],'https://mlb.spacesangels.com'],
    [['https://spacesangels.com.example'],'https://spacesangels.com.example']]],
  ['leoTaskTier', [
    [['hi'],'low'], [['debug deployment',['admin']],'critical'],
    [['hi',['admin']],'high'], [['debug deployment'],'high'],
    [['draft a message'],'medium']]],
  ['canIndexWork',[
    [[work,'https://home',true],true], [[work,'https://mirror'],false],
    [[{...work,publicAccess:false},'https://home'],false],
    [[{...work,searchVisibility:'landing'},'https://home'],true],
    [[{...work,searchVisibility:'landing'},'https://home',true],false],
    [[{...work,searchVisibility:'off'},'https://home'],false],
    [[{...work,canonical:{}},'https://home'],false]]],
  ['extractYouTubeId',[
    [['https://youtu.be/Abc12345_-x'],'Abc12345_-x'],
    [['https://youtube.com/watch?v=Abc12345_-x'],'Abc12345_-x'],
    [['https://youtube.com/embed/Abc12345_-x'],'Abc12345_-x'],
    [['https://youtu.be/bad'],null]]],
  ['isSyncChannel',[
    [['dog-walks'],true],[['general'],true],[['dm-owner'],false],
    [['catch-all'],false],[['errors'],false],[['../private'],false],[[''],false]]]
]
let engine
async function test(index, candidate) {
  const mod=await (engine ??= newQuickJSWASMModuleFromVariant(newVariant(variant,{wasmModule})))
  const vm=mod.newContext()
  try {
    vm.runtime.setMemoryLimit(2*1024*1024)
    vm.runtime.setMaxStackSize(128*1024)
    let ticks=0
    vm.runtime.setInterruptHandler(()=>++ticks>12)
    const [fn,tests]=cases[index]
    // Never attach host APIs, credentials, modules, environment or timers to the guest.
    const script='"use strict";\n'+candidate+'\n;'+fn
    const result=vm.evalCode(script,'review.js',{type:'global'})
    if(result.error){result.error.dispose();return 'invalid'}
    const handler=result.value
    try {
      for (const [args,want] of tests) {
        const handles=args.map(a=>vm.unwrapResult(vm.evalCode('('+JSON.stringify(a)+')')))
        try {
          const value=vm.callFunction(handler,vm.undefined,...handles)
          if(value.error){value.error.dispose();return 'execution_failed'}
          try {
            const actual=value.value
            if(want===null ? !vm.eq(actual,vm.null)
              : typeof want==='boolean' ? !vm.eq(actual,want?vm.true:vm.false)
              : vm.typeof(actual)!=='string'||vm.getString(actual)!==want)return 'failed'
          } finally {value.value.dispose()}
        } finally {handles.forEach(h=>h.dispose())}
      }
      return 'passed'
    } finally {handler.dispose()}
  } finally {vm.dispose()}
}
export default {
  async fetch(req) {
    const url=new URL(req.url)
    if(req.method!=='POST'||url.pathname!=='/review')return new Response(null,{status:404})
    const reply=(status,code=200)=>Response.json({status,reviewRequired:true,engine:'quickjs',revision:sources.revision},{status:code})
    let edit, candidate, index
    try {
      if(!req.body || !req.headers.get('content-type')?.startsWith('application/json'))return reply('rejected',400)
      const reader=req.body.getReader()
      const decoder=new TextDecoder('utf-8',{fatal:true})
      let size=0,text=''
      for(;;){
        const {value,done}=await reader.read()
        if(done)break
        size+=value.length
        if(size>24000){await reader.cancel();return reply('oversize',413)}
        text+=decoder.decode(value,{stream:true})
      }
      edit=JSON.parse(text+decoder.decode())
      index=paths.indexOf(edit.path)
      if(index<0||Object.keys(edit).some(k=>!['path','before','after'].includes(k)))return reply('rejected',400)
      candidate=propose({...edit,source:sources.code[index]}).candidate
    } catch {return reply('rejected',400)}
    try {return reply(await test(index,candidate))}
    catch {engine=undefined;return reply('unavailable',503)}
  }
}
