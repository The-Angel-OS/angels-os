import { it, expect, vi } from 'vitest'
import { campaignForReview, variation, draftsQuery } from '../../src/services/offerDrafts'
import { nextCheck } from '../../src/services/nextCheck'
import { engagement } from '../../src/services/engagement'
vi.mock('../../src/services/guardianTurn', () => ({ pool: (p: unknown) => p }))
it('requires a draft and keeps campaign copy separate from product visibility', () => {
  expect(campaignForReview({ title: 'Original' })).toBeNull()
  const data = { title: 'Sign', campaignCopy: 'Choose your road' }
  expect(campaignForReview(data)).toMatchObject({ paused: true, kind: 'house' })
  expect(() => campaignForReview({ ...data, status: 'published' })).toThrow()
  for (const copy of ['x', 'https://other.test', '<img>', 'x'.repeat(161)])
    expect(() => campaignForReview({ ...data, campaignCopy: copy })).toThrow()
  expect(draftsQuery).toContain('p.tenant_id=d.tenant_id')
  expect(draftsQuery).toContain('d.tenant_id=$1')
})
it('only previews eligible local destinations', () => {
  const d = { id: 1, status: 'draft', slug: 'road', copy: 'test copy', headline: 'Sign' }
  expect(variation(d, ['road'])).toBeNull()
  d.status = 'published'
  expect(variation(d, [])).toBeNull()
  expect(variation({ ...d, slug: '../x' }, ['../x'])).toBeNull()
  expect(variation(d, ['road'])?.url).toBe('/products/road')
})
it('keeps empty samples distinct from missing reports and unverified outcomes', () => {
  expect(nextCheck([])).toContain('No optional')
  expect(nextCheck(undefined)).toContain('unavailable')
  for (const [kind, label] of [
    ['sign', 'destination'],
    ['product', 'stock'],
    ['basket', 'shipping'],
    ['handoff', 'separately'],
  ])
    expect(nextCheck([{ kind, hits: 2 }])).toContain(label)
})
it('accepts explicit consent and writes only aggregate counters for the request host', async () => {
  const query = vi.fn().mockResolvedValue({ rows: [{ hits: 1 }] })
  const payload = { query }
  const headers = new Headers({
    origin: 'https://www.spacesangels.com',
    host: 'www.spacesangels.com',
    'content-type': 'application/json',
    'content-length': '150',
  })
  const json = async () => ({
    consent: true,
    kind: 'product',
    source: 'sign',
    seconds: 8,
    exit: true,
    depth: 50,
    tenant: 45,
    url: 'ignored',
    person: 'ignored',
  })
  const res = await engagement({ payload, headers, json } as never)
  expect(res.status).toBe(204)
  expect(query.mock.calls[0][1]).toEqual(['www.spacesangels.com', 'product', 'sign', 8, 50, 1])
})
