import { expect, it, vi, beforeEach } from 'vitest'
import { interval, facilities } from '@/services/facilityDesk'
const { query, dm } = vi.hoisted(() => ({ query: vi.fn(), dm: vi.fn() }))
vi.mock('@/services/merchantReview', () => ({ ownsLeoDM: dm }))
vi.mock('@/services/guardianTurn', () => ({ pool: () => ({ query }) }))
vi.mock('@/utilities/apiRateLimiter', () => ({ applyRateLimit: () => null }))
const start = new Date(Math.ceil(Date.now() / 86400000) * 86400000 + 86400000).toISOString()
const slot = {
  room: 2,
  guests: 10,
  start,
  kind: 'Event',
  title: 'Supper',
  duration: 60,
  before: 15,
  after: 15,
}
beforeEach(() => {
  query
    .mockReset()
    .mockImplementation(async (sql: string) => ({
      rows: sql.startsWith('SELECT id FROM tenants')
        ? [{ id: 5 }]
        : sql.startsWith('SELECT name,capacity')
          ? [{ name: 'Hall', capacity: 80 }]
          : sql.startsWith('INSERT')
            ? [{ id: 9 }]
            : [],
    }))
  dm.mockReset().mockResolvedValue(false)
})
function call(
  action: string,
  extra: object = {},
  roles = ['super_admin'],
  headers: Record<string, string> = {},
) {
  return facilities({
    headers: new Headers({
      'content-type': 'application/json',
      host: 'www.spacesangels.com',
      origin: 'https://www.spacesangels.com',
      'sec-fetch-site': 'same-origin',
      ...headers,
    }),
    data: { action, site: 5, owner: 7, ...slot, ...extra },
    user: { collection: 'users', id: 7, roles },
    payload: { secret: 'test-fixture' },
  } as any)
}
it('includes both buffers across UTC midnight', () => {
  const result = interval(slot)!
  expect(Date.parse(result.until) - Date.parse(result.from)).toBe(90 * 60000)
  expect(Date.parse(result.from)).toBe(Date.parse(start) - 900000)
})
it.each([
  { duration: 0 },
  { after: -1 },
  { before: 1440 },
  { before: 1.2 },
  { room: '2' },
  { guests: 0 },
  { start: '2030-02-30' },
  { title: ' ' },
  { kind: 'Other' },
])('rejects invalid input %o', (bad) => expect(interval({ ...slot, ...bad })).toBeNull())
it('rejects untrusted origins, nonmanagers, cross-portal writes and unverified private chats', async () => {
  expect((await call('load', {}, [], { origin: 'https://invalid.test' })).status).toBe(403)
  expect((await call('load', {}, [])).status).toBe(403)
  expect((await call('confirm', { site: 8 })).status).toBe(403)
  expect((await call('load', { space: '8', channel: 'dm-7-leo' })).status).toBe(403)
  dm.mockResolvedValue(true)
  expect((await call('cancel', { space: '8', channel: 'dm-7-leo', id: 1 })).status).toBe(403)
  expect((await call('load', { space: '8', channel: 'dm-7-leo' })).status).toBe(200)
})
it('previews without holding, confirms only the exact terms and handles competing inserts', async () => {
  const { proof, expires } = await (await call('preview')).json()
  expect(proof).toHaveLength(64)
  expect(query.mock.calls.some(([sql]) => sql.startsWith('INSERT'))).toBe(false)
  expect((await call('confirm', { proof, expires, guests: 11 })).status).toBe(409)
  expect((await call('confirm', { proof, expires: 0 })).status).toBe(409)
  expect(await (await call('confirm', { proof, expires })).json()).toEqual({ reserved: 9 })
  query
    .mockResolvedValueOnce({ rows: [{ id: 5 }] })
    .mockResolvedValueOnce({ rows: [{ name: 'Hall' }] })
    .mockRejectedValueOnce({ code: '23P01' })
  expect((await call('confirm', { proof, expires })).status).toBe(409)
})
it('blocks capacity mismatches and reports a busy room before confirming', async () => {
  query.mockResolvedValueOnce({ rows: [{ id: 5 }] }).mockResolvedValueOnce({ rows: [] })
  expect((await call('preview')).status).toBe(400)
  query
    .mockResolvedValueOnce({ rows: [{ id: 5 }] })
    .mockResolvedValueOnce({ rows: [{ name: 'Hall' }] })
    .mockResolvedValueOnce({ rows: [{}] })
  expect((await call('preview')).status).toBe(409)
})
