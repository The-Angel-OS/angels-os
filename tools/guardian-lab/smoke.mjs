// Exercise the Worker contract with a fake container. No submitted source runs locally.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {propose,checks,paths} from './policy.mjs'
const worker=readFileSync(new URL('./worker.mjs',import.meta.url),'utf8')
const code=worker.replace(/^import .*$/gm,'').replace('export class Lab','class Lab').replace('export default','const service=')
const {Lab,service}=new Function('DurableObject','propose','checks',code+'\nreturn {Lab,service}')(class{},propose,checks)
const path=paths[0],source=readFileSync(path,'utf8'),before=source.split('\n')[0]
const edit={path,source,before,after:'// smoke test\n'+before}
for(const fail of [false,true]){
 let stopped=0,starts=0
 const lab=new Lab()
 lab.ctx={container:{
  start(options){assert.equal(options.enableInternet,false);assert.equal(options.env,undefined);starts++},
  async exec(argv){
   if(fail) throw Error('simulated failure')
   assert(['node','timeout'].includes(argv[0]))
   if(argv[0]==='timeout')assert(argv.includes('--permission'))
   return {async output(){return {exitCode:0}}}
  },
  async destroy(){stopped++}
 }}
 const env={LAB:{idFromName:name=>name,get(name){assert.equal(name,'guardian-serial');return lab}}}
 const post=data=>service.fetch(new Request('https://lab/review',{method:'POST',body:JSON.stringify(data)}),env)
 assert.equal((await service.fetch(new Request('https://lab/review'),env)).status,404)
 await assert.rejects(()=>post({...edit,path:'package.json'}))
 assert.equal(starts,0)
 if(fail)await assert.rejects(()=>post(edit),/simulated failure/)
 else assert.equal((await (await post(edit)).json()).reviewRequired,true)
 assert.equal(stopped,1)
 assert.equal(starts,1)
}
console.log('PASS private review API contract, allowed paths, network disabled, review gate, cleanup on success and failure')
