export const paths = ['src/utilities/editorialOrigin.ts','src/utilities/leoRouting.ts','src/utilities/worksCanonical.ts','src/utilities/computeEmbedUrl.ts','src/services/portalDirectory.ts']
export function propose({path,source,before,after}) {
  if (!paths.includes(path) || ![source,before,after].every(v=>typeof v==='string' && v.length<=16000 && !v.includes('\0')) ||
      !before || before.length+after.length>4096 || source.split(before).length!==2 || before===after)
    throw Error('Require one unique, bounded edit to an approved module')
  const candidate=source.replace(before,()=>after)
  if (candidate.length>16000) throw Error('Candidate too large')
  return {path,candidate}
}
export function checks(path) {
  if(!paths.slice(0,2).includes(path))throw Error('QuickJS only')
  return path===paths[0] ?
    "import assert from 'node:assert/strict'; import {editorialOrigin as f} from './candidate.mts'; for(const h of ['spacesangels.com','platform.spacesangels.com','www.spacesangels.com'])assert.equal(f('https://'+h),'https://www.spacesangels.com');assert.equal(f('https://mlb.spacesangels.com'),'https://mlb.spacesangels.com')" :
    "import assert from 'node:assert/strict'; import {leoTaskTier as f} from './candidate.mts'; assert.equal(f('hi'),'low');assert.equal(f('debug deployment',['admin']),'critical');assert.equal(f('hi',['admin']),'high')"
}
