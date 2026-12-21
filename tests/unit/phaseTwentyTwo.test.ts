import { expect, it, vi } from 'vitest'
import { compareDraft, requiredPrice, type Saved } from '../../src/services/supplierQuotes'
import { engagement } from '../../src/services/engagement'
import type { PODSyncProduct } from '../../src/lib/fulfillment/types'
import { readFileSync } from 'node:fs'
const variant = {
  externalVariantId: '2',
  name: 'M',
  sku: 'm',
  inStock: true,
  costCents: 1129,
  retailPriceCents: 1411,
  currency: 'USD',
}
const item: PODSyncProduct = {
  provider: 'printify',
  externalProductId: 'a',
  title: 'tee',
  variants: [variant],
}
const row: Saved = {
  title: 'tee',
  cents: '1411',
  pod: {
    account: 'shop',
    externalProductId: 'a',
    variants: [{ externalVariantId: '2', sku: 'm' }],
  },
}
it('limits a matched quote to the manager projection', () => {
  expect(compareDraft(row, 'shop', [item])).toEqual({
    title: 'tee',
    cost: 1129,
    price: 1411,
    available: 282,
    issue: null,
  })
})
it('holds unmatched products and wrong shop, stock, SKU, currency and price', () => {
  for (const patch of [
    { inStock: false },
    { sku: 'other' },
    { currency: 'EUR' },
    { externalVariantId: '3' },
    { retailPriceCents: 1000 },
    { costCents: 0 },
    { costCents: undefined },
  ]) {
    expect(
      compareDraft(row, 'shop', [{ ...item, variants: [{ ...variant, ...patch }] }]).cost,
    ).toBeNull()
  }
  expect(compareDraft(row, 'other', [item]).cost).toBeNull()
  expect(compareDraft(row, 'shop', []).cost).toBeNull()
})
it('solves the minimum target in cents with percentage rounding', () => {
  for (const fee of [0, 1, 290, 5000, 9999])
    for (const cost of [1, 1129, 1411, 1526]) {
      const price = requiredPrice(cost, fee)!
      const net = (n: number) => n - Math.round((n * fee) / 10000)
      expect(net(price)).toBeGreaterThanOrEqual(cost)
      expect(net(price - 1)).toBeLessThan(cost)
    }
  expect(requiredPrice(10, 10000)).toBeNull()
  expect(requiredPrice(-1, 0)).toBeNull()
})
it('gates private costs by host and membership and strips costs from imports', () => {
  const code = readFileSync('src/endpoints/fulfillment-pod-ops.ts', 'utf8')
  const status = code.slice(code.indexOf('export const podStatusHandler'))
  expect(status).toContain('studio || costs')
  expect(status.indexOf('if (!(await userCanManageTenant')).toBeGreaterThan(0)
  expect(status.indexOf('if(costs)')).toBeGreaterThan(
    status.indexOf('if (!(await userCanManageTenant'),
  )
  expect(code).toContain('delete publicVariant.costCents')
})
it('previews valid samples and rejects missing consent without writing', async () => {
  const query = vi.fn()
  const headers = new Headers({
    host: 'www.spacesangels.com',
    origin: 'https://www.spacesangels.com',
    'content-type': 'application/json',
    'content-length': '120',
  })
  for (const consent of [true, false]) {
    const json = async () => ({
      consent,
      kind: 'shop',
      seconds: 3,
      depth: 0,
      exit: false,
      source: 'direct',
    })
    const r = await engagement({
      payload: { query },
      url: '/api/guardian/engagement?preview=1',
      headers,
      json,
    } as never)
    expect(r.status).toBe(consent ? 204 : 400)
  }
  expect(query).not.toHaveBeenCalled()
})
