import { expect, it, vi } from 'vitest'
import { podStatusHandler } from '../../src/endpoints/fulfillment-pod-ops'
const { credentials, catalog, query } = vi.hoisted(() => ({
  credentials: vi.fn(),
  catalog: vi.fn(),
  query: vi.fn(),
}))
vi.mock('@/lib/fulfillment/config', () => ({ getConnectedPODCredentials: credentials }))
vi.mock('@/lib/fulfillment/providers/printify', () => ({ fetchPrintifyProducts: catalog }))
vi.mock('@/services/guardianTurn', () => ({ pool: () => ({ query }) }))
function request(manager: boolean) {
  const find = vi.fn(async ({ collection }: { collection: string }) => ({
    docs: collection === 'tenants' ? [{ id: 5 }] : manager ? [{ id: 4 }] : [],
  }))
  return {
    headers: new Headers({ host: 'clearwater-cruisin.spacesangels.com' }),
    user: { id: 9, collection: 'users', roles: [] },
    url: 'https://clearwater-cruisin.spacesangels.com/api/fulfillment-ops/pod/status?view=costs&tenantId=1',
    payload: { find },
  }
}
it('does not contact a supplier for guests or non-managers', async () => {
  expect((await podStatusHandler({ ...request(false), user: null } as never)).status).toBe(401)
  expect((await podStatusHandler(request(false) as never)).status).toBe(403)
  expect(credentials).not.toHaveBeenCalled()
  expect(catalog).not.toHaveBeenCalled()
})
it('binds authorized quotes to the request host and omits provider identifiers', async () => {
  const r = request(true)
  credentials.mockResolvedValue({ provider: 'printify', shopId: 'shop', apiToken: 'test-only' })
  query.mockResolvedValue({
    rows: [
      {
        title: 'Design',
        cents: '1411',
        pod: { account: 'shop', externalProductId: 'p', variants: [{ externalVariantId: 'v' }] },
      },
    ],
  })
  catalog.mockResolvedValue([
    {
      provider: 'printify',
      externalProductId: 'p',
      variants: [
        {
          externalVariantId: 'v',
          costCents: 1129,
          retailPriceCents: 1411,
          currency: 'USD',
          inStock: true,
        },
      ],
    },
  ])
  const res = await podStatusHandler(r as never)
  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toContain('no-store')
  expect(credentials).toHaveBeenCalledWith(r.payload, 5, 'printify')
  expect(query.mock.calls[0][1]).toEqual([5])
  expect((await res.json()).quotes).toEqual([
    { title: 'Design', price: 1411, cost: 1129, available: 282, issue: null, usRates: [] },
  ])
})

it('limits the mobile delivery response to a versioned manager summary', async () => {
  const r = request(true)
  r.url = r.url.replace('view=costs', 'view=merchant-summary')
  credentials.mockResolvedValue({ provider: 'printify', shopId: 'shop', apiToken: 'fixture' })
  query.mockResolvedValue({
    rows: [
      {
        title: 'Private title',
        cents: 1411,
        pod: { account: 'shop', externalProductId: 'p', variants: [] },
      },
    ],
  })
  catalog.mockResolvedValue([])
  expect((await podStatusHandler({ ...r, user: null } as never)).status).toBe(401)
  const res = await podStatusHandler(r as never)
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({
    version: 1,
    checked: expect.any(String),
    summary: { checked: 0, losses: 0, unresolved: 1 },
  })
})

it('requires an owned private DM on the current portal before preparing a card', async () => {
  const r = request(true)
  r.url = r.url.replace('view=costs', 'view=primer&space=12&channel=dm-9-leo')
  credentials.mockClear()
  expect((await podStatusHandler({ ...r, user: null } as never)).status).toBe(401)
  expect((await podStatusHandler({ ...request(false), url: r.url } as never)).status).toBe(403)
  expect(
    (await podStatusHandler({ ...r, url: r.url.replace('dm-9', 'dm-42') } as never)).status,
  ).toBe(403)
  query.mockResolvedValueOnce({ rows: [] })
  expect((await podStatusHandler(r as never)).status).toBe(403)
  expect(query).toHaveBeenLastCalledWith(expect.any(String), [5, 12, 'dm-9-leo', 9])
  expect(credentials).not.toHaveBeenCalled()
  credentials.mockResolvedValue({ provider: 'printify', shopId: 'shop', apiToken: 'fixture' })
  query.mockResolvedValueOnce({ rows: [{ id: 1 }] }).mockResolvedValueOnce({ rows: [] })
  const res = await podStatusHandler(r as never)
  expect(res.headers.get('cache-control')).toContain('no-store')
  expect(await res.json()).toEqual({ kind: 'delivery-price', version: 1, items: [] })
})
