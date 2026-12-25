import { it, expect } from 'vitest'
import { picks, topicsFor, discoverySetting } from '@/utilities/discovery'
import { previewQuote } from '@/services/previewQuote'
it('respects off and normalizes topic settings', () => {
  expect(discoverySetting({ enabled: 'false' })).toBeUndefined()
  expect(discoverySetting({ enabled: false, heading: 42 })).toEqual({
    enabled: false,
    heading: '',
    topics: '',
  })
  expect(topicsFor(' Reddick,Ocala,Ocala,a,beta,gamma,zulu')).toEqual([
    'Reddick',
    'Ocala',
    'beta',
    'gamma',
  ])
})
it('skips archive, current story and repeated parts', () => {
  const rows = ['latest', 'current', 'drive Part A', 'drive Part B', 'Ocala', 'Reddick'].map(
    (title, id) => ({ title, id, slug: 'post-' + id }),
  )
  expect(picks(rows, ['Reddick', 'Ocala'], 0, [0], 'post-1').map((r) => r.id)).toEqual([5, 4, 2])
  expect(picks([], [], 1, [])).toEqual([])
})
const row = { label: 'White / M', cost: 1050, shipping: [595, 495], stock: true }
function fixture(matrix = [row], product = '6b28819fcee3df1e7e02744f') {
  return {
    quotes: [{ matrix, issue: null }],
    draftBindings: [JSON.stringify(['shop', product])],
    productIds: [125],
  } as unknown as Parameters<typeof previewQuote>[0]
}
const run = (data = fixture(), actor = 'a') =>
  previewQuote(data, 'soul-van', 'M', actor, '2026-12-25')
it('binds reviewed totals to the user and supplier quote', () => {
  expect(run()).toMatchObject({ price: 2495, total: 2990, shipping: 495 })
  expect(run()?.key).toEqual(run()?.key)
  expect(run()?.key).not.toEqual(run(fixture(), 'b')?.key)
  expect(run()?.key).not.toEqual(run(fixture([{ ...row, shipping: [695] }]))?.key)
})
it('refuses missing, mismatched and ambiguous variants', () => {
  for (const rows of [
    [],
    [row, row],
    [{ ...row, shipping: [] }],
    [{ ...row, stock: false }],
    [{ ...row, label: 'White / S' }],
  ])
    expect(run(fixture(rows))).toBeNull()
  expect(run(fixture([row], 'wrong'))).toBeNull()
  expect(previewQuote(fixture(), 'escape-crew', 'M', 'a', 'day')).toBeNull()
})
