import { it, expect, vi, afterEach } from 'vitest'
import { asksForCosts, compareDelivery, readiness, usRates } from '../../src/services/merchantMath'
import { merchantCards, privateComparison } from '../../src/services/merchantReview'
import { sandboxStatus } from '../../src/services/sandboxStatus'
const { credentials, catalog, shipping, query } = vi.hoisted(() => ({
  credentials: vi.fn(),
  catalog: vi.fn(),
  shipping: vi.fn(),
  query: vi.fn(),
}))
vi.mock('@/services/guardianTurn', () => ({ pool: () => ({ query }) }))
vi.mock('@/lib/fulfillment/config', () => ({ getConnectedPODCredentials: credentials }))
vi.mock('@/lib/fulfillment/providers/printify', () => ({
  fetchPrintifyProducts: catalog,
  fetchCatalogShipping: shipping,
}))
afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})
const profile = { variant_ids: [42], countries: ['US'], first_item: { cost: 399, currency: 'USD' } }
const sample = {
  title: 'Tee',
  price: 1411,
  cost: 1129,
  available: 282,
  issue: null,
  usRates: [399, 495, 799],
}
it('accepts distinct matching US first-item rates in cents only', () => {
  expect(
    usRates(
      {
        profiles: [
          null,
          profile,
          profile,
          { ...profile, countries: ['CA'] },
          { ...profile, variant_ids: [43] },
          ...[-1, 495, 0, 0.5].map((cost) => ({
            ...profile,
            first_item: { cost, currency: 'USD' },
          })),
          { ...profile, first_item: { cost: 3, currency: 'EUR' } },
        ],
      },
      '42',
    ),
  ).toEqual([0, 399, 495])
  expect(usRates({ profiles: [profile] }, '0')).toEqual([])
})
it('keeps unknown shipping distinct from a verified zero rate', () => {
  expect(compareDelivery(sample).map((v) => v.remainder)).toEqual([-117, -213, -517])
  expect(readiness([sample, { ...sample, usRates: [] }, { ...sample, usRates: [0] }])).toEqual({
    checked: 2,
    losses: 1,
    unresolved: 1,
  })
})
const actor = {
  tenantId: 5,
  spaceId: 3,
  userId: 9,
  channelSlug: 'dm-9-leo',
  merchantRequested: true,
}
it('denies shared, unrelated and unrequested conversations before retrieving any supplier data', async () => {
  const payload = {} as never
  for (const ctx of [
    { ...actor, channelSlug: 'general' },
    { ...actor, channelSlug: 'dm-7-leo' },
    { ...actor, merchantRequested: false },
  ]) {
    expect(await privateComparison(payload, ctx)).toMatch(/Private costs/)
  }
  expect(query).not.toHaveBeenCalled()
  query.mockResolvedValue({ rows: [] })
  expect(await privateComparison(payload, { ...actor, roles: ['super_admin'] })).toMatch(
    /Private costs/,
  )
  expect(credentials).not.toHaveBeenCalled()
  expect(asksForCosts('what is my Printify margin?')).toBe(true)
  expect(asksForCosts('list our products')).toBe(false)
})
it('requires a matching active portal manager membership', async () => {
  query.mockResolvedValue({ rows: [{ id: 5 }] })
  const find = vi.fn().mockResolvedValue({ docs: [] })
  await privateComparison({ find } as never, actor)
  expect(find.mock.calls[0][0].where.and).toContainEqual({ tenant: { equals: 5 } })
  expect(credentials).not.toHaveBeenCalled()
})
function seed() {
  credentials.mockResolvedValue({ provider: 'printify', shopId: '1', apiToken: 'private' })
  query.mockResolvedValue({
    rows: ['one', 'two'].map((id) => ({
      title: 'Tee',
      cents: 1411,
      pod: { account: '1', externalProductId: id, variants: [{ sku:'TEST-M',externalVariantId: '42' }] },
    })),
  })
  catalog.mockResolvedValue(
    ['one', 'two'].map((id) => ({
      externalProductId: id,
      provider: 'printify',
      blueprintId: 1,
      printProviderId: 2,
      variants: [
        {
          sku:'TEST-M',externalVariantId: '42',
          currency: 'USD',
          costCents: 1129,
          retailPriceCents: 1411,
          inStock: true,
        },
      ],
    })),
  )
  shipping.mockResolvedValue({ profiles: [profile] })
}
it('reuses one profile within a lookup, never returns supplier credentials and fails closed on absent rates', async () => {
  seed()
  const result = await merchantCards({} as never, 5)
  expect(result?.summary.losses).toBe(2)
  expect(JSON.stringify(result)).not.toContain('private')
  expect(shipping).toHaveBeenCalledTimes(1)
  shipping.mockRejectedValue(new Error('offline'))
  expect((await merchantCards({} as never, 5))?.summary.unresolved).toBe(2)
})
it('returns only matched comparisons in a verified private Leo conversation', async () => {
  seed()
  query.mockResolvedValueOnce({ rows: [{ id: 3 }] })
  const result = await privateComparison({ find: async () => ({ docs: [{}] }) } as never, actor)
  expect(JSON.parse(result).items[0].scenarios[0].remainder).toBe(-117)
  expect(result).not.toContain('private')
})
it('isolates the Square sandbox from production credentials and all payment writes', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue({
      ok: true,
      json: async () => ({
        location: { id: 'test', status: 'ACTIVE', capabilities: ['CREDIT_CARD_PROCESSING'] },
      }),
    })
  vi.stubGlobal('fetch', fetcher)
  const env = { SQUARE_SANDBOX_LOCATION_ID: 'test', SQUARE_SANDBOX_ACCESS_TOKEN: 'stub' }
  await sandboxStatus({ SQUARE_ACCESS_TOKEN: 'prod' })
  await sandboxStatus({ ...env, SQUARE_ACCESS_TOKEN: 'stub' })
  expect(fetcher).not.toHaveBeenCalled()
  expect(await sandboxStatus(env)).toContain('verified')
  expect(fetcher).toHaveBeenCalledWith(
    'https://connect.squareupsandbox.com/v2/locations/test',
    expect.objectContaining({ method: 'GET', redirect: 'error' }),
  )
})
