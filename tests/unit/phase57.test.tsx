// @vitest-environment jsdom
import React from 'react'
import { it, expect, vi, afterEach } from 'vitest'
import { render, fireEvent, screen, cleanup } from '@testing-library/react'
import { WatchMemory, elapsed, marker, Briefing } from '@/components/shop/WatchMemory'
import { exploreReply } from '@/services/exploreReply'
import { matchesRefund } from '@/services/sandboxCycle'
import type { Payload } from 'payload'
afterEach(cleanup)
const point = { post: 123, video: 'a1234567890', seconds: 75 }
it('validates offsets and video IDs', () => {
  expect(elapsed('1:02:03')).toBe(3723)
  for (const raw of ['3:60', '-1', '1:4.2', '0', '9999999', '1::00']) expect(elapsed(raw)).toBe(0)
  expect(marker({ ...point, video: 'invalid' })).toBeNull()
  expect(marker({ ...point, post: -1 })).toBeNull()
})
it('explicitly saves, reads from a second client and clears only this position', async () => {
  let value: unknown = null
  const request = async (path: string, init?: RequestInit) => {
    if (path.startsWith('/api/users/me')) return Response.json({ user: { id: 99 } })
    if (!path.endsWith('watch-v1-5')) throw Error()
    if (init?.method === 'POST') {
      value = JSON.parse(String(init.body)).value
      return Response.json({ doc: { value } })
    }
    return Response.json({ value })
  }
  const seek = vi.fn()
  const mount = () =>
    render(
      <WatchMemory
        request={request}
        post={123}
        video={point.video}
        tenant={5}
        frame={{ current: null }}
        seek={seek}
      />,
    )
  mount()
  expect(value).toBeNull()
  fireEvent.change(screen.getByLabelText('Optional playback time'), { target: { value: '1:15' } })
  fireEvent.click(screen.getByText('Save entered time'))
  await screen.findByText('Saved at 1:15')
  expect(value).toEqual(point)
  cleanup()
  mount()
  fireEvent.click(screen.getByText('Check saved position'))
  fireEvent.click(await screen.findByText('Resume at 1:15'))
  expect(seek).toHaveBeenCalledWith(75)
  fireEvent.click(screen.getByText('Clear position'))
  await screen.findByText('Position cleared.')
  expect(value).toEqual({})
})
it('keeps the mobile post query when adding resume time', async () => {
  const request = async (path: string) =>
    Response.json(
      path.includes('/users/me')
        ? { user: { id: 1 } }
        : path.includes('/posts?')
          ? { docs: [{ tenant: 5, id: 123, slug: 'drive', title: 'Drive' }] }
          : { value: path.includes('watch') ? point : { topic: 'Nature' } },
    )
  const pick = vi.fn()
  render(
    <Briefing tenant={5} request={request} pick={pick} href={(p) => '/posts/view?id=' + p.id} />,
  )
  fireEvent.click(screen.getByText('Open Guardian briefing'))
  expect((await screen.findByRole('link')).getAttribute('href')).toBe('/posts/view?id=123&t=75')
  expect(pick).toHaveBeenCalledWith('Nature')
})
it('builds a private briefing from one portal and prioritizes the explicit topic', async () => {
  const query = vi.fn(async () => ({
    rows: [
      { key: 'portal-stories-v1-5', value: [123] },
      { key: 'portal-watch-v1-5', value: point },
      { key: 'portal-interest-v1-5', value: { topic: 'Nature' } },
      { key: 'clearwater-walk-v1', value: { completed: 2 } },
    ],
  }))
  const find = vi
    .fn()
    .mockResolvedValueOnce({ docs: [{ id: 123, title: 'Ocala', slug: 'drive' }] })
    .mockResolvedValueOnce({ docs: [{ id: 124, title: 'Nature walk', slug: 'nature' }] })
  const db = { db: { pool: { query } }, find } as unknown as Payload
  const text = await exploreReply(
    db,
    { tenantId: 5, slug: 'clearwater-cruisin' },
    11,
    'My Guardian briefing',
  )
  expect(text).toContain('drive?t=75')
  expect(text).toContain('2 / 3')
  expect(text).toContain('Nature walk')
  expect(find.mock.calls[1][0].where.and).toContainEqual({ title: { like: 'Nature' } })
  expect(query).toHaveBeenCalledWith(expect.anything(), [
    11,
    expect.arrayContaining(['portal-watch-v1-5']),
  ])
})
it('requires the payment record to agree with the exact completed refund', () => {
  const amount = { currency: 'USD', amount: 2500 }
  const record = {
    id: 'p',
    status: 'COMPLETED',
    location_id: 'loc',
    reference_id: 'demo',
    amount_money: amount,
    refunded_money: amount,
    refund_ids: ['r'],
  }
  const match = (x: Partial<typeof record>) =>
    matchesRefund({ ...record, ...x }, 'p', 'loc', 'demo', 2500, 'r')
  expect(match({})).toBe(true)
  for (const x of [
    { refund_ids: ['wrong'] },
    { refunded_money: { ...amount, amount: 2400 } },
    { location_id: 'wrong' },
    { reference_id: 'other' },
    { status: 'FAILED' },
  ])
    expect(match(x)).toBe(false)
})
