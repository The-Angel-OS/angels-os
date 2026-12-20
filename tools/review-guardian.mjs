import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

// Run from a clean, dedicated checkout. Dry-run by default.
const [file, flag] = process.argv.slice(2)
assert.ok(file && (!flag || flag === '--apply'), 'Usage: node tools/review-guardian.mjs file.json [--apply]')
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
if (flag) {
  assert.ok(git('branch','--show-current').startsWith('guardian/'),'Use a dedicated guardian/ branch')
  patch()
  console.log('Working tree only. Inspect the diff and run Guardian tests before publishing.')
}
