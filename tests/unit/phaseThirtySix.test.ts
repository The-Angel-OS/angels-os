import { it, expect, vi } from 'vitest'
import { shopActivity } from '@/services/shopActivity'
import { merchantIntent } from '@/components/merchantPlan'
import { destination, quoteDestination } from '@/services/checkoutReview'
const { rates, query } = vi.hoisted(() => ({ rates: vi.fn(), query: vi.fn() }))
vi.mock('@/services/guardianTurn', () => ({ pool: () => ({ query }) }))
vi.mock('@/lib/fulfillment/config', () => ({
  getConnectedPODCredentials: async () => ({
    provider: 'printify',
    shopId: '2',
    apiToken: 'fixture',
  }),
}))
vi.mock('@/lib/fulfillment/providers/printify', () => ({ fetchPrintifyShippingRates: rates }))
it('separates consented commerce counts by source without inferring sales', () => {
  const rows = [
    { kind: 'product', hits: 8, source: 'direct' },
    { kind: 'basket', hits: 4, source: 'direct' },
    { kind: 'handoff', hits: 1, source: 'direct' },
    { kind: 'handoff', hits: 5, source: 'sign' },
  ]
  expect(shopActivity(rows, 'direct')).toEqual({ views: 8, starts: 1, adds: 4, per100: 12.5 })
  expect(shopActivity(rows, 'sign').per100).toBeNull()
})
it('recognizes a proposal request as read-only and restricts addresses', () => {
  expect(merchantIntent('Propose draft prices')).toEqual({ kind: 'view' })
  expect(merchantIntent('Approve all prices')).toBeNull()
  expect(destination('dc')).toBe('dc')
  expect(destination('__proto__')).toBeNull()
  expect(destination({ address1: 'home' })).toBeNull()
})
it('checks the shop and draft and uses only a standard US quote', async () => {
  const pod = { account: '2', externalProductId: 'tee', variants: [{ externalVariantId: '42' }] }
  query
    .mockResolvedValueOnce({ rows: [{ pod: { ...pod, account: 'other' } }] })
    .mockResolvedValue({ rows: [{ pod }] })
  expect(await quoteDestination({} as never, 5, 125, 'dc')).toBeNull()
  expect(rates).not.toHaveBeenCalled()
  rates
    .mockResolvedValueOnce([{ id: 'standard', currency: 'USD', rateCents: 499 }])
    .mockResolvedValue([{ id: 'standard', currency: 'USD', rateCents: -10 }])
  expect(await quoteDestination({} as never, 5, 125, 'dc')).toBe(499)
  expect(rates.mock.calls[0][2].zip).toBe('20500')
  expect(await quoteDestination({} as never, 5, 125, 'ny')).toBeNull()
  expect(query.mock.calls[0][1]).toEqual([5, 125])
})
import { reconcileRefs } from '@/services/checkoutReview'
it('reports only counts and distinguishes missing references from cancellations', () => {
  expect(
    reconcileRefs(
      [
        { supplier: 'A', state: 'shipped' },
        { supplier: 'B', state: 'queued' },
      ],
      [{ id: 'A', status: 'canceled' }],
    ),
  ).toEqual({ matched: 1, outside: 1, conflicts: 1 })
  expect(reconcileRefs([], [])).toEqual({ matched: 0, outside: 0, conflicts: 0 })
})
