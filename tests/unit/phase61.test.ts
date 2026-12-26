import { it, expect, vi } from 'vitest'
import { galleryReview, gallerySelection } from '@/endpoints/leo-gallery-review'
import { validPair, peerAllowed, humanDM, pairChannel } from '@/services/people'
import type { Payload } from 'payload'
it('checks both active participants and refuses duplicate, third party and wrong-space calls', async () => {
  const row = { participants: [3, 12], slug: 'dm-12-3', id: 6, space_id: 18 }
  expect(validPair(row, 3)).toBe(true)
  expect(validPair(row, 4)).toBe(false)
  expect(validPair({ ...row, participants: [3, 3] }, 3)).toBe(false)
  expect(validPair({ ...row, participants: [3, 12, 4] }, 3)).toBe(false)
  expect(humanDM('dm-3-leo')).toBe(false)
  const query = vi.fn(async (sql: string) => ({
    rows: sql.includes('select t.id') ? [{ id: 5, role: 'tenant_admin' }] : [row],
  }))
  const db = { db: { pool: { query } } } as unknown as Payload
  expect(await peerAllowed(db, 5, 3, 3)).toBe(false)
  expect(await peerAllowed(db, 5, 3, 12)).toBe(false)
  expect(await pairChannel(db, 'site', 3, 18, row.slug)).toBe(6)
  expect(await pairChannel(db, 'site', 3, 19, row.slug)).toBeNull()
  expect(await pairChannel(db, 'site', 4, 18, row.slug)).toBeNull()
})
it('appends only ordered, eligible photos after explicit approval and rejects changed posts', async () => {
  const query = vi.fn(async () => ({ rows: [{ id: 5, role: 'tenant_admin', slug: 'site' }] }))
  const post = {
    id: 23,
    title: 'Park',
    updatedAt: 'v1',
    layout: [{ blockType: 'content' }],
    _status: 'published',
  }
  const payload = {
    db: { pool: { query } },
    find: vi.fn(async ({ collection }) =>
      collection === 'posts'
        ? { totalDocs: 1, docs: [post] }
        : {
            docs: [1, 2].map((id) => ({
              id,
              tenant: 5,
              createdBy: 3,
              url: '/image',
              mimeType: 'image/jpeg',
            })),
          },
    ),
    findByID: vi.fn(async () => post),
    update: vi.fn(async (_opts: any) => post),
  }
  const run = (action: string, revision = 'v1') =>
    galleryReview({
      payload,
      user: { id: 3, collection: 'users' },
      headers: new Headers({ host: 'site', origin: 'https://site' }),
      json: async () => ({
        action,
        revision,
        id: 23,
        slug: 'park',
        tenant: '5',
        owner: '3',
        channel: 'dm-3-leo',
        space: '18',
        date: '2026-12-23',
        ids: [2, 1],
      }),
    } as any)
  expect((await run('preview')).status).toBe(200)
  expect((await run('approve', 'v0')).status).toBe(409)
  expect(payload.update).not.toHaveBeenCalled()
  expect((await run('approve')).status).toBe(200)
  expect(payload.update.mock.calls[0][0].data.layout).toEqual([
    ...post.layout,
    { blockType: 'gallery', columns: '3', images: [{ image: 2 }, { image: 1 }] },
  ])
  for (const ids of [[], [1, 1], [1, 3]]) expect(gallerySelection(ids, [1, 2])).toBeNull()
})
