import { it, expect, vi } from 'vitest'
import { shippingPreference, merchantIntent } from '@/components/merchantPlan'
import { shopChecks } from '@/services/shopChecks'
import { merchantDesk } from '@/services/merchantDesk'
const { query, save } = vi.hoisted(() => ({ query: vi.fn(), save: vi.fn() }))
vi.mock('@/services/guardianTurn', () => ({ pool: () => ({ query }) }))
vi.mock('@/services/SettingService', () => ({ setJsonSetting: save, getJsonSetting: vi.fn() }))
vi.mock('@/utilities/apiRateLimiter', () => ({ applyRateLimit: () => null }))
vi.mock('@/services/merchantReview', () => ({
  canCompare: async () => false,
  merchantCards: vi.fn(),
}))
vi.mock('@/services/sandboxCycle', () => ({ sandboxCycle: vi.fn() }))
it('accepts only explicit rehearsal modes and bounded integer cents', () => {
  expect(merchantIntent('Diagnose my shop?')).toEqual({ kind: 'view' })
  expect(merchantIntent('show shipping preferences')).toEqual({ kind: 'view' })
  expect(merchantIntent('Ship all orders')).toBeNull()
  expect(shippingPreference({ mode: 'buyer', limit: 100, secret: 'discard' })).toEqual({
    mode: 'buyer',
    limit: 0,
  })
  for (const limit of [-1, 0.1, Infinity, '500', 10000000])
    expect(shippingPreference({ mode: 'split', limit })).toBeUndefined()
  expect(shippingPreference({ mode: 'dispatch' })).toBeUndefined()
})
it('distinguishes absent evidence, quote failures and order exceptions', () => {
  expect(shopChecks(undefined, undefined, 0, true).join(' ')).toMatch(
    /unavailable.*order read.*incomplete/,
  )
  const notes = shopChecks({ conflicts: 1, unlinked: 1, untracked: 2 }, 2, 1, false).join(' ')
  expect(notes).toMatch(/SKU.*Duplicate.*Missing links.*carrier scan/)
  expect(notes).not.toContain('No local order exceptions')
})
it('binds writes to authenticated manager, portal and revision and never calls fulfillment', async () => {
  query.mockImplementation(async (sql: string) => ({
    rows: sql.startsWith('select id from tenants') ? [{ id: 5 }] : [],
  }))
  const send = (over: object, roles = ['super_admin']) =>
    merchantDesk({
      user: { collection: 'users', id: 7, roles },
      payload: {},
      headers: new Headers({
        host: 'example.test',
        origin: 'https://example.test',
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
      }),
      data: {
        action: 'remember',
        question: 'Compare shipping',
        site: 5,
        owner: 7,
        revision: '0',
        preference: { mode: 'split', limit: 500, extra: 'discard' },
        ...over,
      },
    } as never)
  for (const over of [{ site: 4 }, { owner: 6 }]) expect((await send(over)).status).toBe(403)
  expect((await send({}, [])).status).toBe(403)
  expect((await send({ revision: 'bad' })).status).toBe(409)
  expect((await send({ preference: { mode: 'split', limit: -1 } })).status).toBe(400)
  expect(save).not.toHaveBeenCalled()
  expect((await send({})).status).toBe(200)
  expect(save).toHaveBeenCalledExactlyOnceWith(
    {},
    { tenantId: 5, entityName: 'MerchantPreview', entityId: '7' },
    'shipping-v1',
    { mode: 'split', limit: 500 },
    { isPrivate: true },
  )
  expect(query.mock.calls.every(([sql]) => !/(insert|update|delete) /i.test(sql))).toBe(true)
})
