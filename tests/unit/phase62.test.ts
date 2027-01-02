import { expect, it, vi } from 'vitest'
import { intent, converse, discover } from '@/services/conversations'
vi.mock('@/services/leoBoundary', () => ({ portalActor: vi.fn(async () => ({ tenantId: 5 })) }))
vi.mock('@/services/guardianTurn', () => ({ pool: (db: any) => db }))
it('distinguishes titles and phrases including curly quotes', () => {
  expect(intent('Find my dog park videos')).toEqual({ kind: 'video', term: 'dog park' })
  expect(intent('Where did I say “in the park”?')).toEqual({ kind: 'speech', term: 'in the park' })
  expect(intent('Only videos', 'Daisy')).toEqual({ kind: 'video', term: 'Daisy' })
})
it('requires tenant and transcript evidence for timed links', async () => {
  const query = vi
    .fn()
    .mockResolvedValue({
      rows: [
        {
          slug: 'dogs',
          title: 'Dogs',
          content: 'at the dog park',
          start_sec: 64.7,
          source_type: 'youtube',
        },
      ],
    })
  const result = await discover({ query } as any, 5, 'Where did I say "dog park"?')
  expect(query.mock.calls[0][0]).toContain('c.tenant_id=p.tenant_id')
  expect(query.mock.calls[0][0]).toContain("p.access='public'")
  expect(query.mock.calls[0][0]).toContain('t.content is not null')
  expect(result.items[0].path).toBe('/posts/dogs?t=64')
})
function request(body: any, user = 3) {
  const query = vi
    .fn()
    .mockResolvedValueOnce({ rows: [{ id: 5, slug: 'clearwater-cruisin' }] })
    .mockResolvedValue({ rows: [] })
  const run = converse({
    payload: { query },
    user: user ? { collection: 'users', id: user } : null,
    headers: new Headers({ host: 'clearwater-cruisin.spacesangels.com' }),
    json: async () => body,
  } as any)
  return { query, run }
}
it('rejects guest history, stale accounts and switched portals', async () => {
  expect((await request({ action: 'list', tenant: 5, owner: 0 }, 0).run).status).toBe(401)
  expect((await request({ action: 'list', tenant: 5, owner: 4 }).run).status).toBe(409)
  expect((await request({ action: 'ask', tenant: 1, owner: 3 }).run).status).toBe(409)
})
it('scopes thread reads to an exact owner and portal', async () => {
  const id = '00000000-0000-0000-0000-000000000000'
  const { query, run } = request({ action: 'open', tenant: 5, owner: 3, id })
  expect((await run).status).toBe(404)
  expect(query.mock.calls[1][1]).toEqual([5, 3, id])
})
