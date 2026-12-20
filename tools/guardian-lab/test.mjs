import {unstable_dev} from 'wrangler'
import {fixtures} from './probe.mjs'
import {paths} from './policy.mjs'
const remote=process.argv.includes('--remote-binding')
let server
try{
 server=await unstable_dev(remote?'probe.mjs':'limited.mjs',{config:remote?'probe.json':'wrangler.json',ip:'127.0.0.1',port:0,...(remote?{}:{local:true}),experimental:{disableExperimentalWarning:true}})
 for(const [i,[idx,before,after,want]] of fixtures.entries()){
  const res=await server.fetch(remote?'/'+i:'/review',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({path:paths[idx]||'.env',before,after})})
  const body=await res.text()
  if(!body.startsWith('{'))throw Error(body.slice(0,160));const result=JSON.parse(body)
  console.log(remote?'Cloudflare':'workerd',i,want,result.status,res.status,result.revision?.slice(0,8))
  if(result.status!==want || !result.reviewRequired || result.engine!=='quickjs')process.exitCode=1
 }
 if(!remote){
   const first={path:paths[1],before:'return "critical"',after:'return /* check */ "critical"'}
   const second={path:paths[4],before:'!reserved.has(slug)',after:'!reserved.has(slug) /* check */'}
   const conflict={...second,after:'!reserved.has(slug) && !slug.startsWith("video-")'}
   for(const [input,want] of [[conflict,'passed'],[{edits:[first,second]},'passed'],[{edits:[first,conflict]},'failed'],[{edits:[first,first]},'rejected']]){
     const response=await server.fetch('/review',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input)})
     const result=await response.json()
     console.log('Combined fixture',want,result.status)
     if(result.status!==want)process.exitCode=1
   }
 }
} catch(e){console.error(e.message?.slice(0,200));process.exitCode=1} finally{await server?.stop()}
