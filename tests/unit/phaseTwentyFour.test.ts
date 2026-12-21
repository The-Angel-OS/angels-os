import { expect, it } from 'vitest'
import { decodeCard, preview, pricingPrompt } from '../../src/components/primerCard'
import { deliveryPreview } from '../../src/services/merchantMath'
const item = { title: 'Sample', price: 1411, cost: 1129, rates: [399, 495] }
const input = { kind: 'delivery-price', version: 1, items: [item] }
it('accepts only verified draft fields and ignores actions', () => {
  const q = {
    title: 'Sample',
    price: 1411,
    cost: 1129,
    available: 282,
    issue: null,
    usRates: [495, 399, 399],
    secret: 'omit',
  }
  const card = deliveryPreview([q, { ...q, usRates: [] }])
  expect(decodeCard({ ...card, action: 'publish' })).toEqual(input)
  expect(JSON.stringify(card)).not.toContain('omit')
})
it('rejects unknown kinds, malformed cents and unbounded lists', () => {
  for (const c of [
    { ...input, kind: 'html' },
    { ...input, version: 2 },
    { ...input, items: Array(21).fill(item) },
    ...[-1, 1.5, Infinity, '5', null].map((cost) => ({ ...input, items: [{ ...item, cost }] })),
  ])
    expect(() => decodeCard(c)).toThrow()
})
it('previews cents without mutating a draft', () => {
  expect(preview(item, 399, '14.11')).toEqual({ delivered: 1528, remainder: -117 })
  expect(preview(item, 399, '15,28')?.remainder).toBe(0)
  expect(preview(item, 495, '19.9')?.remainder).toBe(366)
  expect(preview(item, 0, '20')).toBeNull()
  for (const p of ['', '1e2', '-4', '1.299', 'NaN']) expect(preview(item, 399, p)).toBeNull()
  expect(item.price).toBe(1411)
})
it('offers a card for a pricing question only', () => {
  expect(pricingPrompt('Compare Printify shipping and margins on my drafts')).toBe(true)
  expect(pricingPrompt('Show my drafts')).toBe(false)
})
