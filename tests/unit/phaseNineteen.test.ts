import { availableCart } from '../../src/services/cartAvailability'
import { readFileSync } from 'node:fs'
import { describe, it, expect, vi } from 'vitest'
import { estimate, money } from '../../src/services/quoteMath'
import { journeys, publicRoute, readTest } from '../../src/services/journeys'
import { listings } from '../../src/services/storeShelf'
vi.mock('../../src/services/guardianTurn', () => ({ pool: (p: unknown) => p }))
describe('Journey minimization', () => {
  it('strips query parameters and excludes private routes', () => {
    expect(publicRoute('/en/posts/one?token=x')).toBe('/posts/one')
    for (const s of [
      '/dashboard',
      '/admin',
      '/checkout',
      '/account',
      '/posts/a%20b',
      '/orders',
      '/products/../a',
    ])
      expect(publicRoute(s)).toBeNull()
    expect(readTest('[{"path":"/dashboard","ms":2}]')).toBeNull()
    expect(readTest('bad')).toBeNull()
    expect(readTest('[{"path":"/shop","ms":2}]')).toHaveLength(1)
  })
  const visit = (at: string, path = '/', visitor = 'secret') => ({
    at: '2026-12-21T' + at + ':00Z',
    path,
    visitor,
  })
  it('groups only same-day adjacent requests and emits no codes', () => {
    expect(
      journeys([
        visit('09:10', '/shop'),
        visit('09:09', '/', 'other'),
        visit('09:08'),
        visit('08:38'),
      ]),
    ).toEqual([
      {
        steps: [
          { path: '/', gap: 120 },
          { path: '/shop', gap: null },
        ],
        truncated: false,
      },
    ])
    expect(journeys([visit('09:10'), visit('09:09', '/login'), visit('09:08')])).toEqual([])
    expect(journeys([visit('00:02'), { ...visit('23:59'), at: '2026-12-20T23:59:00Z' }])).toEqual(
      [],
    )
  })
  it('bounds playback', () =>
    expect(journeys(Array(70).fill(visit('11:00')))[0].steps).toHaveLength(30))
})
describe('Creator commerce', () => {
  const data = {
    sale: '30',
    fee: '3',
    fixed: '.30',
    reserve: '1',
    profit: '5',
    budget: '25',
    spent: '12',
    clicks: '100',
    orders: '2',
  }
  it('rejects incomplete inputs and fractional counts', () => {
    expect(money('')).toBeNull()
    expect(money('1e5')).toBeNull()
    expect(estimate({ ...data, fixed: '0.30', orders: '1.1' }, '10', '5')).toBeNull()
  })
  it('counts freight, fees, reserves, profit and ads', () => {
    expect(estimate({ ...data, fixed: '0.30' }, '10', '5')).toEqual({
      before: 1280,
      limit: 780,
      cac: 600,
      remaining: 1300,
      rate: 2,
      result: 1360,
      hold: false,
    })
    expect(estimate({ ...data, fixed: '0.30', orders: '0' }, '10', '5')?.hold).toBe(true)
  })
  it('only projects public product fields in the selected portal', async () => {
    const query = vi.fn(async (_sql: string, _args: number[]) => ({
      rows: [{ title: 'Item', slug: 'item', cents: '200', private: 'secret' }],
    }))
    expect(await listings({ query } as never, 5)).toEqual([
      { title: 'Item', slug: 'item', cents: 200 },
    ])
    expect(query.mock.calls[0][1]).toEqual([5])
    for (const clause of [
      'tenant_id=$1',
      "_status='published'",
      'deleted_at is null',
      'available_until>now()',
      'inventory>0',
    ])
      expect(query.mock.calls[0][0]).toContain(clause)
  })
})

it('filters expired and sold out simple products before shop pagination', () => {
  const page = readFileSync('src/app/[locale]/(app)/shop/page.tsx', 'utf8')
  expect(page).toContain('availableUntil: { greater_than: new Date().toISOString() }')
  expect(page).toContain('inventory: { greater_than: 0 }')
  expect(page).toContain('enableVariants: { equals: true }')
  expect(page).toContain('tenantFilter,')
  expect(page).not.toContain('href="/dashboard/products"')
})

it('checks expiry and combined quantities before checkout', () => {
  const product = { id: 2, availableUntil: '2026-07-31T23:59:59Z', inventory: 1 }
  const now = Date.parse(product.availableUntil)
  const one = { product, quantity: 1 }
  expect(availableCart([one], now)).toBe(false)
  expect(availableCart([one], now - 1)).toBe(true)
  expect(availableCart([one, one], now - 1)).toBe(false)
  expect(availableCart([{ product: { id: 1, enableVariants: true }, quantity: 1 }])).toBe(false)
  expect(
    availableCart([
      { product: { id: 1, enableVariants: true }, variant: { id: 3, inventory: 0 }, quantity: 1 },
    ]),
  ).toBe(false)
  expect(availableCart([{ product: { id: 1 }, quantity: 1 }])).toBe(true)
})

it('respects expiry on product details, navigation and search discovery', () => {
  for (const file of ['src/components/Header/index.tsx','src/app/sitemap.ts','src/app/[locale]/(app)/products/[slug]/page.tsx']) {
    expect(readFileSync(file,'utf8')).toContain('availableUntil: { greater_than: new Date().toISOString() }')
  }
})
