import { it, expect, vi } from 'vitest'
import { fetchPrintifyShippingRates } from '../../src/lib/fulfillment/providers/printify'
import { deliveryOptions } from '../../src/services/checkoutReview'
import { merchantIntent } from '../../src/components/merchantPlan'
vi.mock('@/services/guardianTurn', () => ({ pool: vi.fn() }))
vi.mock('@/lib/fulfillment/config', () => ({ getConnectedPODCredentials: vi.fn() }))
it('uses a fictional number only for the explicit sample and never dispatches', async () => {
  const calls: { url: string; body: any }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init.body)) })
    return Response.json({ economy: 439, standard: 535, printify_express: 799 })
  })
  try {
    const sample = {
      name: 'Sample Person',
      email: 'test@example.com',
      countryCode: 'US',
      address1: 'Sample',
      city: 'Washington',
      stateCode: 'DC',
      zip: '20500',
    }
    const items = [{ externalProductId: 'tee', externalVariantId: '42', quantity: 1 }]
    const preview = await fetchPrintifyShippingRates('test', '5', sample, items, undefined, true)
    expect(deliveryOptions(preview).map((r) => r.cents)).toEqual([439, 535, 799])
    expect(calls[0].body.address_to.phone).toBe('+12025550123')
    const ordinary = await fetchPrintifyShippingRates('test', '5', sample, items)
    expect(calls[1].body.address_to.phone).toBeUndefined()
    expect(ordinary.map((r) => r.id)).toEqual(['standard'])
    expect(
      calls.every((c) => c.url === 'https://api.printify.com/v1/shops/5/orders/shipping.json'),
    ).toBe(true)
  } finally {
    vi.unstubAllGlobals()
  }
})
it('rejects invalid shipping options and unsupported currencies', () => {
  const v = { id: 'standard', currency: 'USD', rateCents: 0 }
  expect(
    deliveryOptions([
      v,
      { ...v, rateCents: -1 },
      { ...v, currency: 'EUR' },
      { ...v, id: '__proto__' },
      { ...v, rateCents: 1.5 },
    ]),
  ).toEqual([{ id: 'standard', label: 'Standard', cents: 0 }])
  expect(merchantIntent('Compare Printify shipping')).toEqual({ kind: 'view' })
})
