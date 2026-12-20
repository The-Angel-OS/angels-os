import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

// Run from a clean, dedicated checkout. Dry-run by default.
const [file, flag] = process.argv.slice(2)
assert.ok(file && (!flag || flag === '--apply' || flag === '--verify'), 'Usage: node tools/review-guardian.mjs file.json [--apply|--verify]')
const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim()
const review = JSON.parse(readFileSync(file, 'utf8'))
const base = JSON.parse(readFileSync('src/services/guardianSnapshot.json','utf8'))
assert.equal(review.revision,base.revision)
assert.equal(createHash('sha256').update(review.diff).digest('hex'), review.digest)
assert.equal(git('status','--porcelain'),'','Use a clean checkout')
const files = review.module_path.split(' + ')
const allowed = new Set(['src/utilities/editorialOrigin.ts','src/utilities/leoRouting.ts','src/utilities/worksCanonical.ts','src/utilities/computeEmbedUrl.ts','src/services/portalDirectory.ts'])
assert.ok(files.length > 0 && files.length <= 2 && files.every(f=>allowed.has(f)))
const patch = (...args) => execFileSync('git',['apply',...args,'-'],{encoding:'utf8',input:review.diff})
const paths = patch('--numstat').trim().split('\n').map(line=>line.split('\t')[2])
assert.deepEqual(paths,files)
assert.ok(!/^(?:new file|deleted file|old mode|new mode|rename |copy |GIT binary)/m.test(review.diff))
for(const path of files) assert.equal(git('rev-parse','HEAD:'+path),git('rev-parse',review.revision+':'+path),'Source changed since lab review')
patch('--check')
console.log('Patch applies cleanly', files, review.digest)
if (flag === '--verify') {
  const {mkdtempSync,rmSync}=await import('node:fs')
  const {tmpdir}=await import('node:os')
  const {join}=await import('node:path')
  const {default:ts}=await import('typescript')
  const dir=mkdtempSync(join(tmpdir(),'guardian-index-'))
  const isolated=(args,input)=>execFileSync('git',args,{input,encoding:'utf8',env:{...process.env,GIT_INDEX_FILE:join(dir,'index')}})
  try {
    isolated(['read-tree','HEAD'])
    isolated(['apply','--cached','--whitespace=error','-'],review.diff)
    isolated(['diff','--cached','--check'])
    assert.deepEqual(isolated(['diff','--cached','--name-only']).trim().split('\n').sort(),[...files].sort())
    for(const path of files){
      const result=ts.transpileModule(isolated(['show',':'+path]),{fileName:path,reportDiagnostics:true,compilerOptions:{target:ts.ScriptTarget.ES2022}})
      assert.equal(result.diagnostics?.length,0,'TypeScript syntax error in '+path)
    }
    console.log('## Guardian review\n',isolated(['diff','--cached','--stat']),review.digest,'\nStatic checks passed. Human review and tests pending.')
  } finally {rmSync(dir,{recursive:true,force:true})}
}
if (flag === '--apply') {
  assert.ok(git('branch','--show-current').startsWith('guardian/'),'Use a dedicated guardian/ branch')
  patch()
  console.log('Working tree only. Inspect the diff and run Guardian tests before publishing.')
}
