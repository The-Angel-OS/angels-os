import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {transformSync} from 'esbuild'
import {paths} from './policy.mjs'
const cwd=new URL('../../',import.meta.url)
const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim()
const revision=git('rev-parse','86ef97afbcb42a6ebc2aea4aa00029424980ef0c^{commit}')
const code=paths.map(path=>{
  const original=git('show',revision+':'+path)
  if(original!==readFileSync(new URL(path,cwd),'utf8').trim().replace(/\r\n/g,'\n'))throw Error('Dirty source: '+path)
  const slice=path.endsWith('/portalDirectory.ts')
    ? original.slice(original.indexOf('const reserved ='),original.indexOf('export function source'))
    : original
  if(!slice || (slice!==original && !slice.startsWith('const reserved =')))throw Error('Missing sync policy')
  return transformSync(slice,{loader:'ts',target:'es2020'}).code.replace(/^export function /gm,'function ')
})
writeFileSync(new URL('./sources.json',import.meta.url),JSON.stringify({revision,code},null,2)+'\n')
writeFileSync(new URL('../../src/services/guardianSnapshot.json',import.meta.url),JSON.stringify({revision,code},null,2)+'\n')
import {createRequire} from 'node:module'
writeFileSync(new URL('./engine.wasm',import.meta.url),readFileSync(createRequire(import.meta.url).resolve('@jitl/quickjs-wasmfile-release-sync/wasm')))
