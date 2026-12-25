// @vitest-environment jsdom
import React from 'react'
import { it, expect, vi, afterEach } from 'vitest'
import { render, fireEvent, screen, cleanup } from '@testing-library/react'
import { ContinueExploring } from '@/components/shop/ContinueExploring'
import { exploreReply, exploreIntent } from '@/services/exploreReply'
import { rehearsal } from '@/services/commerceRehearsal'
import type { Payload } from 'payload'
afterEach(cleanup)
const actor = { tenantId: 5, slug: 'clearwater-cruisin' }
const story = { id: 7, title: 'Around Ocala', slug: 'around-ocala', tenant: 5 }
const item = { id: 8, title: 'Ocala mornings', slug: 'morning', tenant: 5 }
function fixture(value: unknown) {
  const query = vi.fn(async () => ({ rows: [{ value }] }))
  const find = vi.fn(async (_options: unknown) => ({ docs: [story] }))
  return { payload: { db: { pool: { query } }, find } as unknown as Payload, query, find }
}
it('never reads personal data without a validated private actor', async () => {
  const { payload, query } = fixture([7])
  expect(await exploreReply(payload, null, 9, 'Show my saved stories')).toContain('private Leo')
  expect(await exploreReply(payload, actor, 9, 'Write a story')).toBeNull()
  expect(query).not.toHaveBeenCalled()
  expect(exploreIntent('Show my favorites from another portal')).toBeUndefined()
})
it('uses only current user, current tenant, published public links and the saved place', async () => {
  const { payload, find, query } = fixture([7])
  expect(await exploreReply(payload, actor, 9, 'Leo, show my saved stories!')).toContain(
    '/posts/around-ocala',
  )
  expect(query).toHaveBeenCalledWith(expect.anything(), [9, 'portal-stories-v1-5'])
  await exploreReply(payload, actor, 9, 'Find related drives')
  const q = find.mock.calls.at(-1)?.[0] as any
  expect(q.overrideAccess).toBe(false)
  expect(q.where.and).toEqual(
    expect.arrayContaining([
      { tenant: { equals: 5 } },
      { access: { equals: 'public' } },
      { _status: { equals: 'published' } },
      { title: { like: 'Ocala' } },
      { id: { not_in: [7] } },
    ]),
  )
})
it('keeps notes out of progress and denies a mismatched portal', async () => {
  const { payload, query } = fixture({ completed: 2, notes: 'local only' })
  expect(
    await exploreReply(payload, { ...actor, tenantId: 4 }, 9, 'Show my quest progress'),
  ).toContain('available in Clearwater')
  expect(query).not.toHaveBeenCalled()
  const reply = await exploreReply(payload, actor, 9, 'Show my quest progress')
  expect(reply).toContain('2 / 3')
  expect(reply).not.toContain('local only')
})
it('rejects corrupt preferences before querying posts', async () => {
  const { payload, find } = fixture(['bad'])
  await expect(exploreReply(payload, actor, 9, 'Favorites')).rejects.toThrow()
  expect(find).not.toHaveBeenCalled()
})
it('filters suggestions by portal, place and saved IDs on demand', async () => {
  const request = vi.fn(async () =>
    Response.json({
      docs: [story, item, { ...item, id: 9, tenant: 1 }, { ...item, id: 11, title: 'Elsewhere' }],
    }),
  )
  render(
    <ContinueExploring
      rows={[story]}
      request={request}
      href={(p) => '/posts/' + p.slug}
      walk
      tenant={5}
      progress={1}
    />,
  )
  expect(request).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('More drives around Ocala'))
  await screen.findByText('Ocala mornings')
  expect(screen.getAllByRole('link')).toHaveLength(2)
})
it('exercises fulfillment event order, retries, stock and cancellations without provider calls', () => {
  const results = rehearsal()
  expect(results.length).toBeGreaterThanOrEqual(10)
  expect(results.filter((c) => !c.pass)).toEqual([])
})
