import { createHash } from 'node:crypto'
import base from './guardianSnapshot.json'

export const modules = ['src/utilities/editorialOrigin.ts','src/utilities/leoRouting.ts','src/utilities/worksCanonical.ts','src/utilities/computeEmbedUrl.ts','src/services/portalDirectory.ts']
const digests = [
  '8f3f85343cf21e6bfbe2ae539561991aa6340985abb703f1035fe760bc13a98c',
  '5164649e9ea55c3dd8fbea6402b137431b3bd0c15b828214ec42865be0d17651',
  'aefb722d4f342d5499072972c599e38d4b1d05ce7771f788dba84b93a69221ab',
  'c5dcf8d504fcbe23ed8c9c87afda3891d906cf48bede3e7dd56c62a699c4bcc5',
  'd5cd2f3a7da455b95c53a08992191dd5b27be3347e4d894b29836e1db28e75fa',
]

export const sha256=(value:string)=>createHash('sha256').update(value).digest('hex')

export async function readSource(path:string) {
  const i=modules.indexOf(path)
  if(i<0 || !/^[a-f0-9]{40}$/.test(base.revision))throw Error('Path not permitted')
  const url='https://raw.githubusercontent.com/The-Angel-OS/angels-os/'+base.revision+'/'+path
  const response=await fetch(url,{redirect:'error',method:'GET',cache:'no-store',signal:AbortSignal.timeout(8000)})
  if(!response.ok)throw Error('Repository unavailable')
  const source=await response.text()
  if(sha256(source)!==digests[i])throw Error('Source mismatch')
  return {path,revision:base.revision,source,sha256:digests[i]}
}

// A proposal is one literal, single-line edit shared by the TypeScript and
// compiled lab snapshot. Reject compiler-only matches and ambiguous source edits.
export function patchFor(source:string,edit:{path:string;before:string;after:string}){
  const {path,before,after}=edit
  const i=modules.indexOf(path)
  if(i<0 || sha256(source)!==digests[i] || !before.trim() || before===after ||
     before.length+after.length>2048 || /[\x00-\x1f\x7f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(before+after) ||
     source.split(before).length!==2 || base.code[i].split(before).length!==2)
    throw Error('Select one literal common to both snapshots')
  const lines=source.split('\n')
  if(lines.at(-1)==='')lines.pop()
  const row=lines.findIndex(l=>l.includes(before))
  if(row<0)throw Error('Missing anchor')
  const start=Math.max(0,row-3),end=Math.min(lines.length,row+4)
  const range=(start+1)+','+(end-start)
  const hunk=lines.slice(start,end).map((l,j)=>start+j===row?'-'+l+'\n+'+l.replace(before,()=>after):' '+l)
  return ['diff --git a/'+path+' b/'+path,'--- a/'+path,'+++ b/'+path,'@@ -'+range+' +'+range+' @@',...hunk,''].join('\n')
}
