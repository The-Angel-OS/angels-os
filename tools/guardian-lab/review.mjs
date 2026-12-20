import { getPlatformProxy } from 'wrangler'
import { readFileSync } from 'node:fs'
import {fileURLToPath} from 'node:url'
import { paths, propose } from './policy.mjs'
const snapshots=JSON.parse(readFileSync(new URL('./sources.json',import.meta.url),'utf8'))
const command=process.argv[2]
if (command==='list') {
  console.log(JSON.stringify({revision:snapshots.revision,modules:paths.map((path,i)=>({path,source:snapshots.code[i]}))},null,2))
} else {
  if(!command) throw Error('Use list or provide a JSON edit filename')
  const raw=readFileSync(command)
  if(raw.length>24000)throw Error('Oversize request')
  const edit=JSON.parse(raw)
  if(Object.keys(edit).some(k=>!['path','before','after'].includes(k)))throw Error('Use path, before and after only')
  propose({...edit,source:snapshots.code[paths.indexOf(edit.path)]})
  const proxy=await getPlatformProxy({configPath:fileURLToPath(new URL('./probe.json',import.meta.url)),remoteBindings:true,persist:false})
  try{
    const response=await proxy.env.TARGET.fetch('https://internal/review',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(edit)})
    if(!response.ok) throw Error('Private lab returned HTTP '+response.status)
    const result=await response.json()
    if(result.revision!==snapshots.revision||result.reviewRequired!==true||result.engine!=='quickjs')throw Error('Unexpected Worker or stale source revision')
    console.log(JSON.stringify(result))
    if(result.status!=='passed')process.exitCode=1
  } finally{await proxy.dispose()}
}
