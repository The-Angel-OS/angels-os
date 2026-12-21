import { it, expect, vi, beforeEach } from 'vitest'
import { photoDay, selectPhotos, dayWindow } from '../../src/services/photoDay'
import { dayIntent, localDay, decodeDay } from '../../src/components/photoDay'
const { dm, target, permission, query } = vi.hoisted(() => ({
  dm: vi.fn(),
  target: vi.fn(),
  permission: vi.fn(),
  query: vi.fn(),
}))
vi.mock('@/utilities/apiRateLimiter', () => ({ applyRateLimit: () => null }))
vi.mock('@/services/guardianTurn', () => ({ pool: () => ({ query }) }))
vi.mock('@/services/merchantReview', () => ({ ownsLeoDM: dm }))
vi.mock('@/services/myNimue', () => ({ lookupHome: () => 42 }))
vi.mock('@/services/portalDirectory', () => ({ verifyTarget: target }))
vi.mock('@/utilities/canManagePortal', () => ({ canManagePortal: permission }))
vi.mock('@/utilities/mediaQuotas', () => ({ checkPhotoblogCapability: () => ({ allowed: true }) }))
vi.mock('@/services/uploadOwner', () => ({
  uploadOwner: (name: string) =>
    name === 'mine.jpg' ? 9 : name.startsWith('old') ? undefined : 20,
}))
vi.mock('@/utilities/r2Client', () => ({
  getR2Client: () => null,
  r2Bucket: () => '',
  r2PublicUrl: (key: string) => key,
}))
const create = vi.fn(async () => ({ id: 123 }))
const data = {
  space: 10,
  channel: 'dm-9-leo',
  date: '2026-11-01',
  zone: 'America/New_York',
  page: 0,
  action: 'view',
}
const headers = new Headers({
  host: 'www.spacesangels.com',
  origin: 'https://www.spacesangels.com',
  'content-type': 'application/json',
  'sec-fetch-site': 'same-origin',
})
const req = {
  user: { collection: 'users', id: 9 },
  headers,
  data,
  payload: { create, find: async () => ({ docs: [{ id: 1 }] }) },
}
const call = (body: object = {}, extra: object = {}) =>
  photoDay({ ...req, data: { ...data, ...body }, ...extra } as never)
beforeEach(() => {
  vi.clearAllMocks()
  dm.mockResolvedValue(true)
  permission.mockResolvedValue(true)
  target.mockResolvedValue(true)
  const row = {
    name: 'mine.jpg',
    url: 'mine.jpg',
    clock: 'taken',
    stamp: '2026-11-01T05:30:00.000Z',
  }
  query.mockResolvedValue({
    rows: [
      { ...row, id: 1, stamp: '2026-11-01T03:59:00.000Z' },
      { ...row, id: 2 },
      { ...row, id: 3, stamp: '2026-11-01T06:30:00.000Z' },
      { ...row, id: 4, name: 'other.jpg', url: 'other.jpg' },
      { ...row, id: 5, stamp: '2026-11-02T05:00:00.000Z' },
    ],
  })
})
it('recognizes a day request and crosses calendar years', () => {
  expect(dayIntent('Leo, show me yesterday.')).toBe('yesterday')
  expect(dayIntent('show my photos from today')).toBe('today')
  expect(dayIntent('publish yesterday')).toBeUndefined()
  expect(localDay('yesterday', new Date(2026, 0, 1))).toBe('2025-12-31')
  expect(dayWindow('2026-02-29', 'UTC')).toBeNull()
  expect(dayWindow('2026-02-28', 'wrong/zone')).toBeNull()
})
it('rejects guests, cross-origin cookies, foreign portals and wrong conversations', async () => {
  expect((await call({}, { user: null })).status).toBe(401)
  expect(
    (
      await call(
        {},
        {
          headers: new Headers({
            'content-type': 'application/json',
            host: 'www.spacesangels.com',
            origin: 'https://example.org',
          }),
        },
      )
    ).status,
  ).toBe(403)
  target.mockResolvedValueOnce(false)
  expect((await call()).status).toBe(403)
  dm.mockResolvedValueOnce(false)
  expect((await call()).status).toBe(403)
  expect(query).not.toHaveBeenCalled()
})
it('returns both local 01:30 moments on a fall-back day and never includes keys', async () => {
  const res = await call({ tenantId: 42 })
  expect(res.headers.get('cache-control')).toContain('no-store')
  const card = decodeDay(await res.json())
  expect(card.items.map((i) => [i.id, i.time])).toEqual([
    [2, '01:30'],
    [3, '01:30'],
  ])
  expect(JSON.stringify(card)).not.toContain('mine.jpg')
  expect(query.mock.calls[0][1].slice(0, 3)).toEqual([1, 9, 42])
  expect(create).not.toHaveBeenCalled()
  expect(() =>
    decodeDay({ ...card, items: [{ ...card.items[0], image: 'https://example.org' }] }),
  ).toThrow()
})
it('rejects inaccessible, missing, duplicate or excess IDs without a partial write', async () => {
  permission.mockResolvedValueOnce(false)
  expect((await call({ action: 'draft', ids: [2] })).status).toBe(403)
  for (const ids of [[], [2, 2], [2, 4], [2, 1], ['2'], [3, 9]])
    expect((await call({ action: 'draft', ids })).status).toBe(409)
  expect(selectPhotos([], Array(21).fill(2))).toBeNull()
  expect(create).not.toHaveBeenCalled()
})
it('saves only selected photos in chronological order, with fixed draft status', async () => {
  const r = await call({
    action: 'draft',
    ids: [3, 2],
    _status: 'published',
    tenantId: 42,
    existingPostId: 21,
  })
  expect(r.status).toBe(201)
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({
      draft: true,
      data: expect.objectContaining({
        _status: 'draft',
        tenant: 1,
        layout: [
          { blockType: 'mediaBlock', media: 2 },
          { blockType: 'mediaBlock', media: 3 },
        ],
      }),
    }),
  )
})

it('labels legacy timestamps and rejects mismatched or malformed signatures', async () => {
  const row = {
    name: 'old.jpg',
    url: 'old.jpg',
    clock: 'synced',
    stamp: '2026-11-01T06:30:00.000Z',
  }
  query.mockResolvedValueOnce({
    rows: [
      { ...row, id: 1 },
      { ...row, id: 2, clock: 'taken' },
      { ...row, id: 3, name: 'old-aos1-bad.jpg', url: 'old-aos1-bad.jpg' },
      { ...row, id: 4, name: 'other.jpg', url: 'other.jpg' },
    ],
  })
  const res = await call()
  expect(decodeDay(await res.json()).items.map((i) => [i.id, i.clock])).toEqual([[1, 'synced']])
})

it('requires independent media access to legacy attachments without a creator', async () => {
  const old = {
    id: 7,
    name: 'old.jpg',
    url: 'old.jpg',
    legacy: true,
    clock: 'synced',
    stamp: '2026-11-01T06:30:00.000Z',
  }
  query.mockResolvedValue({ rows: [old] })
  const find = vi.fn(async ({ collection }) => ({
    docs: collection === 'media' ? [] : [{ id: 1 }],
  }))
  const extra = { payload: { find, create } }
  expect(decodeDay(await (await call({}, extra)).json()).total).toBe(0)
  expect(find).toHaveBeenCalledWith(
    expect.objectContaining({ collection: 'media', user: req.user, overrideAccess: false }),
  )
  expect((await call({ action: 'draft', ids: [7] }, extra)).status).toBe(409)
  find.mockImplementation(async ({ collection }) => ({
    docs: [{ id: collection === 'media' ? 7 : 1 }],
  }))
  expect(decodeDay(await (await call({}, extra)).json()).total).toBe(1)
  expect(create).not.toHaveBeenCalled()
})

it('revalidates submitted order and forces a separate draft', async () => {
  const story = { title: 'Our walk', intro: 'A morning out', video: '', stops: [] }
  const save = (order: number[], text = story) =>
    call({
      action: 'draft',
      ids: [2, 3],
      journal: { story: text, order },
      existingPostId: 7,
      _status: 'published',
    })
  for (const ids of [[2, 1], [3, 3], [3], [2, 3, 5]]) expect((await save(ids)).status).toBe(409)
  expect((await save([2, 3], { ...story, video: 'https://example.com' })).status).toBe(400)
  expect(create).not.toHaveBeenCalled()
  expect((await save([3, 2])).status).toBe(201)
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({
      draft: true,
      data: expect.objectContaining({
        title: 'Our walk',
        _status: 'draft',
        layout: [
          expect.objectContaining({ blockType: 'content' }),
          { blockType: 'mediaBlock', media: 3 },
          { blockType: 'mediaBlock', media: 2 },
        ],
      }),
    }),
  )
})
