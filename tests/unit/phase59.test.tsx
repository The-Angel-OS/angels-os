// @vitest-environment jsdom
import React from 'react'
import { it, expect, vi, afterEach } from 'vitest'
import { fireEvent, render, screen, cleanup } from '@testing-library/react'
import { Shelf, AddMoment } from '@/components/shop/Moments'
import { moments, videoMatches, mission } from '@/utilities/videoMoments'
import { briefingCards, BriefingCards } from '@/components/shop/BriefingCards'
import { exceptionQueue } from '@/utilities/exceptionQueue'
import { exploreReply } from '@/services/exploreReply'
import type { Payload } from 'payload'
afterEach(cleanup)
const m = { name: 'Great egret', post: 23, video: 'a1234567890', seconds: 75, collection: 'Nature' }
const post = {
  id: 23,
  title: 'A walk',
  slug: 'walk',
  tenant: 5,
  sourceUrl: 'https://youtu.be/a1234567890',
}
it('rejects invalid moments, collection overflow and changed videos', () => {
  for (const bad of [
    { ...m, name: '' },
    { ...m, seconds: 0 },
    { ...m, video: '123' },
    { ...m, collection: ' '.repeat(8) },
  ])
    expect(() => moments([bad])).toThrow()
  expect(() => moments(Array(41).fill(m))).toThrow()
  expect(videoMatches(post, m)).toBe(true)
  expect(videoMatches({ ...post, sourceUrl: 'https://example.com/a1234567890' }, m)).toBe(false)
  expect(videoMatches(post, { ...m, video: 'zzzzzzzzzzz' })).toBe(false)
  expect(mission('Nature')).not.toEqual(mission('Dogs'))
})
it('saves a named moment separately and requires confirmation to remove it', async () => {
  let items: unknown[] = []
  const request = async (url: string, init?: RequestInit) => {
    if (url.includes('/me?')) return Response.json({ user: { id: 9 } })
    if (url.includes('/posts?')) return Response.json({ docs: [post] })
    expect(url).toBe('/api/payload-preferences/portal-moments-v1-5')
    if (init?.method === 'POST') {
      items = JSON.parse(String(init.body)).value
      return Response.json({ doc: { value: items } })
    }
    return Response.json({
      key: 'portal-moments-v1-5',
      user: { relationTo: 'users', value: 9 },
      value: items,
    })
  }
  render(
    <>
      <AddMoment request={request} tenant={5} point={() => m} />
      <Shelf topic="Nature" tenant={5} request={request} href={(s) => '/posts/view?id=' + s.id} />
    </>,
  )
  fireEvent.click(screen.getByText('Save a named moment'))
  fireEvent.change(screen.getByPlaceholderText('Egret takes flight'), { target: { value: m.name } })
  fireEvent.change(screen.getByDisplayValue('Highlights'), { target: { value: 'Nature' } })
  fireEvent.click(screen.getByText('Save moment'))
  await screen.findByText(/Saved at 1:15/)
  expect(items).toEqual([m])
  fireEvent.click(screen.getByText('Open collections'))
  expect((await screen.findByRole('link')).getAttribute('href')).toBe('/posts/view?id=23&t=75')
  fireEvent.click(screen.getByText('Remove moment'))
  expect(items).toHaveLength(1)
  fireEvent.click(screen.getByText('Confirm removal'))
  await screen.findByText(/0 \/ 40 saved/)
  expect(items).toEqual([])
})
it('refuses to replace a collection with a different owner', async () => {
  const request = vi.fn(async (url: string) =>
    Response.json(
      url.includes('users')
        ? { user: { id: 5 } }
        : { key: 'portal-moments-v1-5', user: { relationTo: 'users', value: 6 }, value: [m] },
    ),
  )
  render(<Shelf topic="" request={request} tenant={5} href={() => ''} />)
  fireEvent.click(screen.getByText('Open collections'))
  await screen.findByText('Refresh to check your collections.')
  expect(screen.queryByText(m.name)).toBeNull()
})
it('only offers portal links from briefing cards', () => {
  const text =
    'Your Guardian briefing\n\nNext · [Open](/posts/walk?t=75)\n\nTrap · [Visit](https://example.com)'
  expect(briefingCards('A casual chat')).toEqual([])
  render(<BriefingCards text={text} />)
  expect(screen.getAllByRole('link')).toHaveLength(1)
  expect(screen.getByRole('link').getAttribute('href')).toBe('/posts/walk?t=75')
})
it('counts distinct available videos in the chosen interest and limits cards', async () => {
  const items = [m, { ...m, seconds: 100 }, { ...m, post: 24 }, { ...m, post: 25 }]
  const query = vi.fn(async () => ({
    rows: [
      { key: 'portal-moments-v1-5', value: items },
      { key: 'portal-interest-v1-5', value: { topic: 'Nature' } },
    ],
  }))
  const find = vi
    .fn()
    .mockResolvedValueOnce({ docs: [post, { ...post, id: 24, slug: 'forest' }] })
    .mockResolvedValue({ docs: [] })
  const text = await exploreReply(
    { db: { pool: { query } }, find } as unknown as Payload,
    { tenantId: 5, slug: 'clearwater-cruisin' },
    7,
    'My Guardian briefing',
  )
  expect(text).toContain('Nature · Complete')
  expect(text).toContain('/posts/walk?t=75')
  expect(briefingCards(text!).filter((r) => r.path)).toHaveLength(3)
})
it('isolates merchant flags and excludes customer details', () => {
  const fulfillment = [
    { fulfillmentStatus: 'rejected' },
    { fulfillmentStatus: 'shipped' },
    { fulfillmentStatus: 'cancelled' },
  ]
  const row = {
    tenant: { id: 5 },
    id: 42,
    status: 'processing',
    fulfillment,
    customerEmail: 'private',
  }
  const flags = exceptionQueue(
    [row, { ...row, id: 43, tenant: 6 }, { ...row, id: 44, fulfillment: [] }],
    5,
  )
  expect(flags.map((i) => i.kind)).toEqual(['Routing', 'Tracking', 'Payment'])
  expect(flags.every((i) => i.id === 42)).toBe(true)
  expect(JSON.stringify(flags)).not.toContain('private')
  expect(exceptionQueue([row], 0)).toEqual([])
})
