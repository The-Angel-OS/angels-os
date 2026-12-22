import { expect, it } from 'vitest'
import { renderReview } from '@/services/guardianLedger'
import base from '@/services/guardianSnapshot.json'
import { sha256 } from '@/services/guardianSource'

const row = {
  id: 'a', requester: 1, revision: base.revision, module_path: 'one + two',
  diff: 'patch', digest: sha256('patch'), test_status: 'passed', decision: null,
  reviewer: null, created_at: new Date(0),
}
const report = {
  at: new Date(0).toISOString(), revision: base.revision, healthy: false, stale: false,
  checks: [{ path: 'two', status: 'investigate', next: '<script>', control: 'failed', regression: 'failed' }],
}
it('groups exact paths in multi-file proposals and escapes diagnostic text', () => {
  const html = renderReview([row, { ...row, module_path: 'two.js' }], report)
  expect(html).toContain('proposal history (1)')
  expect(html).toContain('Ready for review')
  expect(html).toContain('minimal regression test')
  expect(html).toContain('&lt;script&gt;')
  expect(html).not.toContain('<script>')
})
it('distinguishes stale evidence, modified patches and prior revisions', () => {
  const html = renderReview([{ ...row, diff: 'changed' }, { ...row, revision: 'older' }], { ...report, stale: true })
  expect(html).toContain('Refresh both controls')
  expect(html).toContain('Integrity check failed')
  expect(html).toContain('Previous revision')
  expect(html).not.toContain('Ready for review')
  expect(html).not.toContain('value="approved"')
})
