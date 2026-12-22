import { beforeEach, it, expect, vi } from 'vitest'
import { logbook } from '../../src/services/logbook'
import { odometer, entry, decodeBook } from '../../src/components/journeyMath'
import { refine, blankStory } from '../../src/components/journal'
import { dayIntent } from '../../src/components/photoDay'
const { query, target, home } = vi.hoisted(() => ({
  query: vi.fn(),
  target: vi.fn(),
  home: vi.fn(),
}))
vi.mock('@/services/guardianTurn', () => ({ pool: () => ({ query }) }))
vi.mock('@/services/myNimue', () => ({ lookupHome: home }))
vi.mock('@/services/portalDirectory', () => ({ verifyTarget: target }))
vi.mock('@/utilities/apiRateLimiter', () => ({ applyRateLimit: () => null }))
const scope = { owner: 9, site: 5, day: '2026-12-21' }
const item = { ...scope, action: 'trip', label: 'Escape', start: '102.1', end: '112.3' }
const headers = new Headers({
  host: 'clearwater-cruisin.spacesangels.com',
  origin: 'https://clearwater-cruisin.spacesangels.com',
  'content-type': 'application/json',
  'sec-fetch-site': 'same-origin',
})
const call = (data: object = item, extra: object = {}) =>
  logbook({
    headers,
    user: { collection: 'users', id: 9 },
    payload: { find: async () => ({ docs: [{ id: 5 }] }) },
    data,
    ...extra,
  } as never)
beforeEach(() => {
  vi.clearAllMocks()
  target.mockResolvedValue(true)
  home.mockResolvedValue(23)
  query.mockImplementation(async (sql: string) => ({
    rows: sql.includes('as today,') ? [{ today: '0', month: '0' }] : [],
  }))
})
it('uses exact odometer tenths and rejects invalid distances', () => {
  expect(odometer('12,4')).toBe(124)
  expect(entry(item)).toEqual({
    key: 't-1021-1123',
    start: 1021,
    end: 1123,
    label: 'Escape',
    video: null,
  })
  for (const end of ['102.1', '100', '9876543', '2e3', '12.23', '-18', ''])
    expect(entry({ ...item, end })).toBeNull()
  expect(dayIntent('Show my mileage for yesterday')).toBe('yesterday')
})
it('isolates users and portals before any private read or mutation', async () => {
  expect((await call(item, { user: null })).status).toBe(401)
  expect(
    (
      await call(item, {
        headers: new Headers({ host: 'www.spacesangels.com', 'content-type': 'application/json' }),
      })
    ).status,
  ).toBe(403)
  expect((await call({ ...item, site: 4 })).status).toBe(403)
  expect((await call({ ...item, owner: 1 })).status).toBe(403)
  target.mockResolvedValueOnce(false)
  expect((await call()).status).toBe(403)
  home.mockResolvedValueOnce(null)
  expect((await call()).status).toBe(403)
  expect((await call({ ...item, day: '2026-02-29' })).status).toBe(400)
  expect(query).not.toHaveBeenCalled()
})
it('rejects repeats and pins SQL to the request identity', async () => {
  expect((await call()).status).toBe(409)
  expect(query).toHaveBeenCalledWith(expect.stringContaining('on conflict do nothing'), [
    5,
    9,
    scope.day,
    't-1021-1123',
    'Escape',
    1021,
    1123,
    null,
  ])
})
it('ignores supplied read identities, returns day and month totals without caching', async () => {
  query
    .mockResolvedValueOnce({ rows: [entry(item)] })
    .mockResolvedValueOnce({ rows: [{ today: '102', month: '456' }] })
  const r = await call({ ...scope, owner: 145, site: 46, action: 'view' })
  expect(r.headers.get('cache-control')).toContain('no-store')
  expect(
    query.mock.calls.every(
      (c) =>
        JSON.stringify(c[1]) ===
        JSON.stringify(c[0].includes('select slot,name') ? [5, 9] : [5, 9, scope.day]),
    ),
  ).toBe(true)
  expect(decodeBook(await r.json(), scope.day)).toEqual({
    ...scope,
    today: 102,
    month: 456,
    profiles: {},
    report: [],
    rows: [entry(item)],
  })
})
it('requires playback attestation, ignores clip paths and only unlinks the scoped entry', async () => {
  const link = {
    ...scope,
    action: 'link',
    video: 'abcdefghijk',
    label: 'Walk',
    path: 'file://private',
  }
  expect((await call(link)).status).toBe(400)
  expect((await call({ ...link, reviewed: true, video: 'https://example.org' })).status).toBe(400)
  query.mockResolvedValueOnce({ rows: [{}] })
  expect((await call({ ...link, reviewed: true })).status).toBe(200)
  expect(query.mock.calls[0][1]).toEqual([
    5,
    9,
    scope.day,
    'v-abcdefghijk',
    'Walk',
    null,
    null,
    'abcdefghijk',
  ])
  expect((await call({ ...scope, action: 'remove', key: 'v-abcdefghijk' })).status).toBe(200)
  const removal = query.mock.calls.find(([sql]) =>
    sql.includes('delete from angel_journal.entries'),
  )!
  expect(removal[1]).toEqual([5, 9, scope.day, 'v-abcdefghijk'])
})
it('supports precise local changes without invalidating the last photo or sending commands', () => {
  const story = {
    ...blankStory(),
    intro: 'A\n\nB',
    stops: ['Pier', 'Cafe'],
    video: 'https://youtu.be/abcdefghijk',
  }
  const edit = (text: string) => refine(text, story, [8, 9, 12])
  expect(edit('swap photos 1 and 3')?.ids).toEqual([12, 9, 8])
  expect(edit('remove photo 2')?.ids).toEqual([8, 12])
  expect(refine('remove photo 1', story, [1])).toBeNull()
  expect(edit('replace paragraph 2 with C')?.story.intro).toBe('A\n\nC')
  expect(edit('remove paragraph 2')?.story.intro).toBe('A')
  expect(edit('replace stop 2 with Beach')?.story.stops).toEqual(['Pier', 'Beach'])
  expect(edit('remove stop 1')?.story.stops).toEqual(['Cafe'])
  expect(edit('remove video')?.story.video).toBe('')
  expect(edit('remove photo 7')).toBeNull()
  expect(story.stops).toHaveLength(2)
})
import { advance, mileageCSV, outline, vehicleOf } from '../../src/components/road'
it('keeps old entries readable and separates vehicle keys', () => {
  const van = entry({ ...item, vehicle: 'van' })!
  const escape = entry({ ...item, vehicle: 'escape' })!
  expect(new Set([van.key, escape.key, entry(item)?.key]).size).toBe(3)
  expect(vehicleOf(van.key)).toBe('van')
  expect(entry({ ...item, vehicle: 'unknown' })).toBeNull()
  expect(
    decodeBook({ ...scope, rows: [van, escape, entry(item)], today: 306, month: 306 }, scope.day)
      .rows,
  ).toHaveLength(3)
})
it('filters poor accuracy, drift, jumps, time reversals and gaps', () => {
  const first = { latitude: 28, longitude: -82, accuracy: 5, time: 1000 }
  const next = { ...first, latitude: 28.001, time: 11000 }
  expect(advance(first, next)?.meters).toBeCloseTo(111.19, 1)
  expect(advance(first, { ...next, time: 80000 })?.meters).toBe(0)
  for (const p of [
    { accuracy: 80 },
    { latitude: 28.00001 },
    { latitude: 29 },
    { time: 1000 },
    { longitude: NaN },
  ])
    expect(advance(first, { ...next, ...p })).toBeNull()
})
it('stores a GPS estimate without points or fabricated CSV odometer values', async () => {
  const gps = {
    ...item,
    action: 'gps',
    id: 'a'.repeat(32),
    vehicle: 'escape',
    tenths: 32,
    latitude: 28,
    longitude: -82,
  }
  const r = entry(gps)!
  expect(r).toEqual({
    key: 'g-' + gps.id + '-escape',
    start: 0,
    end: 32,
    video: null,
    label: 'Escape',
  })
  expect(mileageCSV([{ ...r, day: scope.day }])).toContain('GPS estimate,,,3.2')
  for (const tenths of [0, 3.2, 30001, '1']) expect(entry({ ...gps, tenths })).toBeNull()
  expect((await call({ ...scope, action: 'remove', key: r.key })).status).toBe(200)
})
it('exports only the scoped month and escapes spreadsheet input', async () => {
  const data = { ...scope, action: 'export' }
  expect((await call({ ...data, owner: 1 })).status).toBe(403)
  expect(query).not.toHaveBeenCalled()
  query.mockResolvedValueOnce({ rows: [{ ...entry(item), day: scope.day, label: '=evil,"x"' }] })
  const res = await call(data)
  expect(res.headers.get('cache-control')).toContain('no-store')
  expect((await res.json()).csv).toContain('"\'=evil,""x""",Odometer,102.1,112.3,10.2')
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining('tenant_id=$1 and owner_id=$2 and video_id is null'),
    [5, 9, scope.day],
  )
  query.mockResolvedValueOnce({ rows: Array(5001) })
  expect((await call(data)).status).toBe(413)
})
it('offers labels in entry order and declines to guess between videos', () => {
  const first = entry(item)!
  const second = { ...first, label: 'Pier' }
  const v = entry({ action: 'link', label: 'Walk', reviewed: true, video: 'abcdefghijk' })!
  expect(outline([second, v, first])).toEqual({
    stops: ['Escape', 'Pier'],
    video: 'https://youtu.be/abcdefghijk',
  })
  expect(outline([v, v]).video).toBe('')
})

import { validBatch, noteSQL } from '../../src/services/legacyReview'
import { profileName } from '../../src/components/road'
it('keeps review actions scoped and refuses stale or conflicting batches', async () => {
  for (const ids of [[], [0], [1, 1], ['2'], Array.from({ length: 201 }, (_, i) => i + 1)])
    expect(validBatch(ids)).toBe(false)
  const request = { ...scope, action: 'note', ids: [34, 46] }
  expect((await call({ ...request, owner: 23 })).status).toBe(403)
  expect((await call({ ...request, ids: [1, 1] })).status).toBe(400)
  expect(query).not.toHaveBeenCalled()
  expect((await call(request)).status).toBe(409)
  expect(query).toHaveBeenCalledWith(noteSQL, [5, 9, 23, [34, 46]])
  expect(noteSQL).toContain('where eligible and not noted')
  expect(noteSQL).not.toMatch(/update media|delete from media/i)
})
it('reads review on demand and allows undo only in the personal space', async () => {
  const res = await call({ ...scope, action: 'review' })
  expect((await res.json()).review).toEqual([])
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining('msg.space_id is distinct from $3'),
    [5, 9, 23],
  )
  query.mockResolvedValueOnce({ rows: [{}] })
  expect((await call({ ...scope, action: 'undo', ids: [3] })).status).toBe(200)
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining('delete from angel_journal.legacy_notes'),
    [5, 9, 23, [3]],
  )
})
it('validates profile names, prevents reserved collisions and keeps CSV names quoted', async () => {
  for (const name of ['', ' =foo', '@bar', 'x'.repeat(41)]) expect(profileName(name)).toBe(false)
  const req = { ...scope, action: 'profile', slot: 'v1', name: 'New, Van' }
  expect((await call({ ...req, slot: 'none' })).status).toBe(400)
  expect((await call({ ...req, name: 'ESCAPE' })).status).toBe(409)
  expect((await call(req)).status).toBe(200)
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining('insert into angel_journal.vehicles'),
    [5, 9, 'v1', 'New, Van'],
  )
  const trip = entry({ ...item, vehicle: 'v1' })!
  expect(vehicleOf(trip.key)).toBe('v1')
  query
    .mockResolvedValueOnce({ rows: [{ ...trip, day: scope.day }] })
    .mockResolvedValueOnce({ rows: [req] })
  expect((await (await call({ ...scope, action: 'export' })).json()).csv).toContain('"New, Van"')
  expect((await call({ ...item, vehicle: 'v1' })).status).toBe(400)
})
it('understands a daily briefing request', () =>
  expect(dayIntent('Show my daily briefing for today')).toBe('today'))

import { morningCard, propose, quests } from '../../src/components/journalCommands'
import { inspectLegacy } from '../../src/services/morning'
vi.mock('@/services/photoDay', () => ({
  dayWindow: (_day: string, z: string) => z === 'UTC',
  verifiedKey: () => true,
  thumb: async () => 'data:image/jpeg;base64,YQ==',
}))
vi.mock('@/utilities/r2Client', () => ({
  r2PublicUrl: (file: string) => 'https://example.org/' + file,
}))
it('confines legacy images to eligible records with current read access and canonical keys', async () => {
  const user = { collection: 'users', id: 9 } as never
  const find = vi.fn().mockResolvedValue({
    docs: [
      { id: 1, filename: 'a.jpg' },
      { id: 3, filename: 'c.jpg' },
    ],
  })
  const db = { find } as never
  const rows = ['a', 'b', 'c'].map((x, i) => ({
    id: i + 1,
    filename: x + '.jpg',
    filesize: 60,
    url: 'https://example.org/' + (i === 2 ? 'wrong' : x) + '.jpg',
  }))
  expect(await inspectLegacy(db, user, 5, 8, 23, [1])).toEqual([])
  expect(query).not.toHaveBeenCalled()
  query.mockResolvedValueOnce({ rows })
  expect(await inspectLegacy(db, user, 5, 9, 23, [1, 2, 3])).toEqual([
    { id: 1, image: 'data:image/jpeg;base64,YQ==' },
  ])
  expect(query).toHaveBeenCalledWith(expect.stringContaining('where x.eligible'), [
    5,
    9,
    23,
    [1, 2, 3],
  ])
  expect(find).toHaveBeenCalledWith(
    expect.objectContaining({ overrideAccess: false, user, collection: 'media' }),
  )
})
it('blocks cross-account and oversized preview requests', async () => {
  expect((await call({ ...scope, action: 'inspect', ids: [1], owner: 3 })).status).toBe(403)
  expect((await call({ ...scope, action: 'inspect', ids: [1, 2, 3, 4, 5] })).status).toBe(400)
  expect(query).not.toHaveBeenCalled()
})
it('scopes morning counts to server-derived home, account, date and zone', async () => {
  const data = { day: scope.day, photos: 3, receipts: 1, trips: 1, videos: 0, tenths: 10 }
  query.mockResolvedValueOnce({ rows: [data] })
  const response = await call({ ...scope, owner: 2, site: 3, action: 'morning', zone: 'UTC' })
  expect(query).toHaveBeenCalledWith(expect.stringContaining('m.space_id=$3'), [
    5,
    9,
    23,
    scope.day,
    'UTC',
  ])
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(morningCard(await response.json(), scope.day)).toEqual(data)
  expect(morningCard({ ...data, photos: -1 }, scope.day)).toBeNull()
  expect(quests(data)[0].draft).toBe('Show my daily briefing for ' + scope.day)
  expect((await call({ ...scope, action: 'morning', zone: 'bad' })).status).toBe(400)
})
it('previews exact odometer entries, vehicle changes and reports, rejecting guesses', () => {
  const book = { ...scope, rows: [], month: 0, today: 0 }
  expect(propose('Log drive Escape from 120 to 132.1 for Pier', book)?.label).toContain('12.1 mi')
  expect(propose('Add vehicle Bluebird', book)?.values).toEqual({ slot: 'v1', name: 'Bluebird' })
  expect(propose('Rename vehicle Soul Van to Ranger', book)?.values).toEqual({
    slot: 'van',
    name: 'Ranger',
  })
  for (const cmd of [
    'Add vehicle Escape',
    'Log drive Car from 12 to 14 for Park',
    'Log drive Escape from 8 to 4 for Pier',
    'Rename vehicle Escape to =sum(A1)',
  ])
    expect(propose(cmd, book)).toBeNull()
  expect(propose('Show mileage for Escape', book)?.action).toBeUndefined()
})

import { sequence } from '../../src/components/journal'
import { healthSQL } from '../../src/components/AccessHealth'
it('restricts private access checks to one portal and flags extra personal memberships', () => {
  expect(healthSQL).toContain('and s.tenant_id=$1')
  expect(healthSQL).not.toContain('$1::int is null')
  expect(healthSQL).toContain('owners<>1 or members<>1')
})
const decision = { ...scope, action: 'quest', zone: 'UTC', kind: 'photos', state: 'done' }
it('rejects stale portals and invented quests', async () => {
  expect((await call({ ...decision, site: 7 })).status).toBe(403)
  expect((await call({ ...decision, owner: 11 })).status).toBe(403)
  expect(query).not.toHaveBeenCalled()
  expect((await call(decision)).status).toBe(400)
  expect((await call({ ...decision, kind: 'constructor' })).status).toBe(400)
  expect((await call({ ...decision, kind: 'journal', state: 'paid' })).status).toBe(400)
  expect(query.mock.calls.every(([sql]) => sql.startsWith('select'))).toBe(true)
})
it.each(['done', 'dismissed'])(
  'keeps %s decisions in the scoped journal until undo',
  async (state) => {
    const record = { day: scope.day, kind: 'photos', state }
    query
      .mockResolvedValueOnce({ rows: [{ photos: 1 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [record] })
      .mockResolvedValueOnce({ rows: [record] })
    const card = await (await call({ ...decision, state })).json()
    expect(card.history).toEqual([record])
    expect(quests(card)).toEqual([])
    expect(query).toHaveBeenCalledWith(expect.stringContaining('on conflict do nothing'), [
      5,
      9,
      23,
      scope.day,
      'photos',
      state,
    ])
    expect((await call({ ...decision, state: 'undo' })).status).toBe(200)
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('delete from angel_journal.quests'),
      [5, 9, 23, scope.day, 'photos'],
    )
  },
)
it('keeps chronological endpoints and only uses nearby interior anchors', () => {
  const items = ['06:00', '07:12', '11:00', '14:00', '17:00'].map((time) => ({ time }))
  expect(sequence(items, [430])).toEqual([items[0], items[1], items[4]])
  expect(sequence(items, [0])).toEqual([items[0], items[2], items[4]])
  expect(sequence(items.slice(0, 2))).toHaveLength(2)
})

import { questIntent, questProposal } from '../../src/components/journalCommands'
import { hoursSQL } from '../../src/services/morning'
it('previews only available private tasks and rejects unrelated instructions', () => {
  const day = { day: scope.day, photos: 3, receipts: 0, trips: 0, videos: 0, tenths: 0 }
  expect(questIntent('Show my daily timeline for yesterday')?.date).toBe('yesterday')
  expect(questIntent('dismiss photos quest for 2026-02-30')).toBeNull()
  expect(questIntent('mark photos quest done and publish')).toBeNull()
  expect(questProposal('mark photos quest done', day)?.state).toBe('done')
  expect(questProposal('dismiss receipts quest', day)).toBeNull()
  expect(questProposal('undo photos quest', day)).toBeNull()
  expect(
    questProposal('undo photos quest', {
      ...day,
      decisions: [{ day: day.day, kind: 'photos', state: 'done' }],
    })?.state,
  ).toBe('undo')
  expect(morningCard({ ...day, hours: [{ hour: 25 }] }, day.day)).toBeNull()
})
it('scopes local timeline hours and avoids returning private event details', async () => {
  const hour = { hour: 24, drives: 1, photos: 0, receipts: 0, videos: 0 }
  query.mockResolvedValueOnce({ rows: [{ trips: 1 }] }).mockResolvedValueOnce({ rows: [hour] })
  const res = await call({ ...scope, action: 'quests', zone: 'UTC' })
  expect((await res.json()).hours).toEqual([hour])
  expect(query).toHaveBeenCalledWith(hoursSQL, [5, 9, 23, scope.day, 'UTC'])
  expect(hoursSQL).toContain('m.author_id=$2 and m.space_id=$3')
  expect(hoursSQL).toContain('owner_id=$2 and day=$4')
  expect(hoursSQL).not.toContain('label')
})

import {
  canAssign,
  validDecision,
  enrollmentSource,
  reviewSQL as managerReview,
} from '../../src/services/portalReview'
import { storyLead } from '../../src/components/journalCommands'
import { deliveryRange } from '../../src/services/merchantMath'
it('separates existing editorial labels from available media and product choices', () => {
  const c = { scope: 'auto', posts: 2, products: 0, media: 0 }
  expect(canAssign(c, 'products')).toBe(false)
  expect(canAssign(c, 'posts')).toBe(true)
  expect(canAssign({ ...c, scope: 'shared' }, 'media')).toBe(true)
  expect(canAssign({ ...c, scope: 'media' }, 'posts')).toBe(false)
  expect(canAssign({ ...c, posts: 0 }, 'products')).toBe(true)
})
it('limits reviews to scoped, unchanged grants and trusted enrollment sources', () => {
  expect(validDecision('review', 4, 'remove')).toBe(false)
  expect(validDecision('review', 4, 'investigate')).toBe(true)
  expect(validDecision('label', -1, '3')).toBe(false)
  expect(validDecision('scope', 1, 'all')).toBe(false)
  expect(enrollmentSource('onboarding')).toBe('onboarding')
  expect(enrollmentSource('made up')).toBe('other')
  expect(managerReview).toContain('m.updated_at=$3')
  expect(managerReview).toContain('s.tenant_id=$1')
})
it('keeps exact times, receipt hints and mileage out of proposed copy', () => {
  const b = {
    day: scope.day,
    photos: 2,
    trips: 1,
    videos: 1,
    receipts: 1,
    tenths: 1234,
    hours: [{ hour: 8, photos: 2, receipts: 1, drives: 1, videos: 1 }],
  }
  const lead = storyLead(b, ['08:13', '19:40'])
  expect(lead.prompts.length).toBeGreaterThan(1)
  expect(lead.intro).toContain('evening')
  expect(lead.intro + lead.title).not.toMatch(/receipt|drive|1234|08:13|19:40/i)
  expect(storyLead(b, []).intro).toBe('')
})
it('uses the highest listed shipping cost for an all-rate floor', () => {
  const card = {
    title: 'Example',
    cost: 1129,
    price: 1411,
    available: 282,
    issue: null,
    usRates: [799, 399, 495],
  }
  expect(deliveryRange(card)).toEqual({ low: -517, high: -117, floor: 1928, bestPercent: -8.3 })
  expect(deliveryRange({ ...card, issue: 'Check supplier' })).toBeNull()
})

import { priceCheck, validPolicy, merchantIntent } from '../../src/components/merchantPlan'
import { merchantDesk } from '../../src/services/merchantDesk'
it('models the lowest sustainable price at cent precision', () => {
  const p = { target: 500, fixed: 30, rate: 300, reserve: 50 }
  const out = priceCheck(p, 1129, 799, 2495)!
  expect(out.left).toBe(412)
  expect(out.meets).toBe(false)
  expect(priceCheck(p, 1129, 799, out.floor)!.meets).toBe(true)
  expect(priceCheck(p, 1129, 799, out.floor - 1)!.meets).toBe(false)
  expect(validPolicy({ ...p, rate: 10000 })).toBe(false)
  expect(validPolicy({ ...p, reserve: -1 })).toBe(false)
})
it('recognizes bounded merchant proposals and rejects publication or order requests', () => {
  expect(merchantIntent('Preview product 42 at $24.95')).toMatchObject({ id: 42, amount: 2495 })
  expect(merchantIntent('Set category 3 to products')).toMatchObject({
    kind: 'scope',
    value: 'products',
  })
  expect(merchantIntent('Label media 17 with category 3')).toMatchObject({ id: 17, value: '3' })
  expect(merchantIntent('Preview product 42 at $24.95 and publish')).toBeNull()
  expect(merchantIntent('Order product 42')).toBeNull()
})
it('rejects guest, cross-origin and unauthorized merchant writes before data changes', async () => {
  const guest = await merchantDesk({} as never)
  expect(guest.status).toBe(401)
  expect(guest.headers.get('cache-control')).toContain('no-store')
  const request = {
    user: { collection: 'users', id: 9 },
    headers,
    data: { question: 'Show merchant desk', action: 'load' },
    payload: {},
  }
  expect(
    (
      await merchantDesk({
        ...request,
        headers: new Headers({
          'content-type': 'application/json',
          host: 'clearwater-cruisin.spacesangels.com',
          origin: 'https://other.example',
        }),
      } as never)
    ).status,
  ).toBe(403)
  query.mockResolvedValueOnce({ rows: [{ id: 5 }] })
  expect((await merchantDesk(request as never)).status).toBe(403)
  expect(query.mock.calls.every(([sql]) => sql.startsWith('select'))).toBe(true)
})
