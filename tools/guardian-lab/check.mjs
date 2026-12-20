import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {paths,checks,propose} from './policy.mjs'
// Trusted baseline only. Never run a submitted edit on the operator's machine.
for (const path of paths) {
  const source=readFileSync(path,'utf8')
  const before=source.split('\n')[0]
  const edit={path,source,before,after:'// review\n'+before}
  assert.throws(()=>propose({...edit,path:'.env'}))
  assert.throws(()=>propose({...edit,before:' '}))
  assert.equal(propose(edit).candidate,'// review\n'+source)
  const dir=mkdtempSync(join(tmpdir(),'guardian-lab-'))
  writeFileSync(join(dir,'candidate.mts'),source)
  writeFileSync(join(dir,'check.mjs'),checks(path))
  execFileSync(process.execPath,['--experimental-strip-types',join(dir,'check.mjs')])
  console.log('Baseline and edit bounds OK',path)
}
