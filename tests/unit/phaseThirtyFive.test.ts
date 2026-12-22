import { it, expect } from 'vitest'
import { draftBasket, basketKey } from '../../src/services/draftRehearsal'
const tee = {
  title: 'Tee',
  price: 1411,
  cost: 1129,
  available: 282,
  issue: null,
  usRates: [499, 799],
}
it('shows a conservative one-shirt illustration without mutating the draft', () => {
  const b = draftBasket(125, tee, null)!
  expect(b).toMatchObject({ current: 1411, amount: 2695, shipping: 799, left: 556, example: true })
  expect(tee.price).toBe(1411)
  expect(draftBasket(125, { ...tee, price: 2995 }, null)?.amount).toBe(2995)
})
it('honors portal settings and binds sandbox retries to site, UTC date and quote', () => {
  const b = draftBasket(126, tee, { rate: 0, fixed: 0, target: 100, reserve: 0 })!
  expect(b).toMatchObject({ amount: 2095, example: false, floor: 2028 })
  const key = basketKey(5, b, '2026-12-22')
  expect(key).toBe(basketKey(5, { ...b }, '2026-12-22'))
  expect(key).not.toBe(basketKey(1, b, '2026-12-22'))
  expect(key).not.toBe(basketKey(5, b, '2026-12-23'))
  expect(key).not.toBe(basketKey(5, { ...b, cost: 1200 }, '2026-12-22'))
})
it('blocks missing rates, supplier holds and excessive amounts', () => {
  for (const bad of [
    { usRates: [] },
    { issue: 'Unavailable' },
    { cost: null },
    { price: 55000 },
    { usRates: [NaN] },
  ])
    expect(draftBasket(1, { ...tee, ...bad }, null)).toBeNull()
})
import { vi } from 'vitest'
import { merchantDesk } from '../../src/services/merchantDesk'
const { cycle, cards } = vi.hoisted(() => ({ cycle: vi.fn(), cards: vi.fn() }))
vi.mock('@/services/sandboxCycle', () => ({ sandboxCycle: cycle }))
vi.mock('@/services/merchantReview', () => ({ merchantCards: cards, canCompare: async () => true }))
vi.mock('@/utilities/apiRateLimiter', () => ({ applyRateLimit: () => null }))
vi.mock('@/services/guardianTurn', () => ({
  pool: () => ({
    query: async (sql: string) => ({
      rows: sql.includes('insert into angel_journal.price_reviews')
        ? [{ product_id: 125 }]
        : sql.includes('from tenants') || sql.includes('tenant_memberships')
          ? [{ id: 5 }]
          : [],
    }),
  }),
}))
const request = (data: Record<string, unknown>, roles = ['super_admin']) =>
  merchantDesk({
    user: { collection: 'users', id: 7, roles },
    data: { question: 'Show merchant desk', ...data },
    headers: new Headers({
      host: 'store.example',
      origin: 'https://store.example',
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
    }),
  } as never)
it('requires an unchanged reloaded quote and web administrator for sandbox access', async () => {
  cards.mockResolvedValue({ productIds: [125], quotes: [tee] })
  const result = await (await request({ action: 'load' })).json()
  const key = result.baskets[0].key
  const run = { action: 'rehearse', product: 125, site: 5, owner: 7, revision: '0', key, amount: 1 }
  expect((await request(run, ['tenant_manager'])).status).toBe(403)
  expect((await request({ ...run, site: 6 })).status).toBe(403)
  expect((await request({ ...run, space: 1, channel: 'dm-7-leo' })).status).toBe(403)
  expect((await request({ ...run, key: 'wrong' })).status).toBe(409)
  cards.mockResolvedValueOnce({ productIds: [125], quotes: [{ ...tee, cost: 1200 }] })
  expect((await request(run)).status).toBe(409)
  expect(cycle).not.toHaveBeenCalled()
  cycle.mockResolvedValue({ providerVerified: true, fixtures: 7 })
  const response = await request(run)
  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(cycle.mock.calls[0][0]).toBe(key)
  expect(cycle.mock.calls[0][2]).toBe(2695)
})
it('requires explicit review and rejects stale proposals without a payment', async () => {
  cycle.mockClear()
  cards.mockResolvedValue({ productIds: [125], quotes: [tee], draftBindings: ['shirt-M'] })
  const view = await (await request({ action: 'load' })).json()
  const submission = {
    action: 'approve',
    site: 5,
    owner: 7,
    product: 125,
    revision: '0',
    proposal: view.baskets[0].proposal,
  }
  expect((await request(submission)).status).toBe(400)
  const approved = await (await request({ ...submission, reviewed: true })).json()
  expect(approved.baskets[0].approved).toBe(true)
  cards.mockResolvedValue({ productIds: [125], quotes: [tee], draftBindings: ['shirt-L'] })
  expect((await request({ ...submission, reviewed: true })).status).toBe(409)
  expect(cycle).not.toHaveBeenCalled()
})
