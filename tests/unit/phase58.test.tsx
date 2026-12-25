// @vitest-environment jsdom
import { it, expect, vi } from 'vitest'
import type { Payload } from 'payload'
import { recentChanges } from '@/components/shop/WatchMemory'
import { exploreReply, exploreIntent } from '@/services/exploreReply'
const actor = { tenantId: 5, slug: 'clearwater-cruisin' }
const point = { post: 23, video: '12345678901', seconds: 75 }
function stub() {
  const upsert = vi.fn(async ({ data }) => data)
  const query = vi
    .fn()
    .mockResolvedValueOnce({ rows: [{ id: 12, value: point }] })
    .mockResolvedValue({ rows: [{ id: 12 }] })
  const db = { db: { upsert, pool: { query } } } as unknown as Payload
  return { db, upsert, query }
}
it('orders only current account events in the chosen portal', async () => {
  const request = vi.fn(async (path: string) =>
    Response.json({
      key: path.split('/').pop(),
      user: { relationTo: 'users', value: 3 },
      updatedAt: path.includes('interest') ? '2026-01-02' : '2026-01-01',
      value: path.includes('watch') ? point : path.includes('stories') ? [1] : { topic: 'Nature' },
    }),
  )
  const recent = await recentChanges(request, 7, true, 3)
  expect(request).toHaveBeenCalledTimes(3)
  expect(request.mock.calls.every(([p]) => p.endsWith('-7'))).toBe(true)
  expect(recent.map((r) => r.label)).toEqual([
    'Interest · Nature',
    'Video bookmarked at 1:15',
    'Favorites updated · 1 saved',
  ])
  await expect(recentChanges(request, 7, false, 4)).rejects.toThrow()
})
it('only accepts explicit commands in a private chat', async () => {
  const { db, upsert, query } = stub()
  expect(exploreIntent('Can Leo set my interest to Nature?')).toBeUndefined()
  await exploreReply(db, null, 3, 'Set my interest to Dogs')
  await exploreReply(db, actor, 0, 'Clear my video bookmark')
  await exploreReply(db, actor, 3, 'Set my interest to an arbitrary string')
  expect(upsert).not.toHaveBeenCalled()
  expect(query).not.toHaveBeenCalled()
})
it('writes scoped interests and clears them explicitly', async () => {
  const { db, upsert } = stub()
  await exploreReply(db, actor, 3, 'Leo, set my interest to dogs.')
  expect(upsert.mock.calls[0][0].data).toEqual({
    key: 'portal-interest-v1-5',
    user: { relationTo: 'users', value: 3 },
    value: { topic: 'Dogs' },
  })
  await exploreReply(db, actor, 3, 'Clear my interest')
  expect(upsert.mock.calls[1][0].data.value.topic).toBe('')
})
it('requests confirmation before clearing and rejects changed timestamps', async () => {
  for (const cmd of [
    'Clear my video bookmark',
    'Confirm clear bookmark 23 at 1:16',
    'Confirm clear bookmark 24 at 1:15',
  ]) {
    const { db, query } = stub()
    const reply = await exploreReply(db, actor, 3, cmd)
    expect(reply).toMatch(/Confirm clear bookmark 23 at 1:15|Bookmark changed/)
    expect(query).toHaveBeenCalledTimes(1)
  }
})
it('checks the original marker and owner atomically', async () => {
  const { db, query } = stub()
  const reply = await exploreReply(db, actor, 3, 'Confirm clear bookmark 23 at 1:15')
  expect(reply).toContain('bookmark cleared')
  expect(query.mock.calls[1][1]).toEqual([12, 'portal-watch-v1-5', JSON.stringify(point), 3])
})
it('reports a concurrent move instead of a false success', async () => {
  const { db, query } = stub()
  query.mockResolvedValueOnce({ rows: [] })
  expect(await exploreReply(db, actor, 3, 'Confirm clear bookmark 23 at 1:15')).toContain('changed')
})
it('does not give a resume link for withdrawn content', async () => {
  const db = {
    db: { pool: { query: async () => ({ rows: [{ key: 'portal-watch-v1-5', value: point }] }) } },
    find: async () => ({ docs: [] }),
  } as unknown as Payload
  expect(await exploreReply(db, actor, 3, 'Show my video bookmark')).toContain('No available')
})
