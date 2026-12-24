// @vitest-environment jsdom
import React from 'react'
import { it, expect, afterEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import { BookingDemo } from '@/components/BookingDemo'
import { PrimerCard } from '@/components/PrimerPanel'
import { LeoOverview } from '@/components/LeoOverview'
import { focusStore, focusContext, portalFocus } from '@/services/portalFocus'
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const click = (label: string) => fireEvent.click(screen.getByText(label))
const props = {
  origin: '',
  user: '3',
  space: '18',
  channel: 'dm-3-leo',
  question: 'Portal overview',
}
const brief = {
  user: 3,
  name: 'Harbor',
  pending: 2,
  revision: null,
  body: null,
  checked: '2026-12-24T12:00:00Z',
  operations: { rooms: 3, orders: 2, drafts: 4, uploads: 9 },
}
it('renders a private overview and confirms focus only after preview', async () => {
  const req = vi
    .fn()
    .mockResolvedValueOnce(Response.json(brief))
    .mockResolvedValueOnce(Response.json({ revision: 'abc' }))
  vi.stubGlobal('fetch', req)
  render(<PrimerCard {...props} />)
  expect(req).not.toHaveBeenCalled()
  click('Open portal overview')
  await screen.findByText('Harbor')
  fireEvent.click(screen.getByRole('button', { name: 'Focus on Draft posts' }))
  expect(req).toHaveBeenCalledTimes(1)
  click('Confirm save')
  await screen.findByText(/Focus saved/)
  expect(JSON.parse(req.mock.calls[1][1].body)).toEqual({
    action: 'save',
    user: 3,
    space: 18,
    channel: 'dm-3-leo',
    revision: null,
    body: 'Review draft posts on Harbor',
  })
  act(() => {
    window.dispatchEvent(new Event('nimue:portal'))
  })
  expect(screen.queryByText('Harbor')).toBeNull()
})
it('does not render in group channels or expose operations to ordinary members', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...brief, operations: null })))
  const { rerender } = render(<PrimerCard {...props} channel="general" />)
  expect(screen.queryByText('Open portal overview')).toBeNull()
  rerender(<LeoOverview user="3" />)
  click('Open portal overview')
  await screen.findByText('Harbor')
  expect(screen.queryByText(/Processing orders/)).toBeNull()
})
it('rejects a stale user, unauthorized site, wrong DM, anonymous or cross-origin write', async () => {
  const query = vi
    .fn()
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ id: 5, role: 'tenant_admin' }] })
  const payload = { db: { pool: { query } } } as never
  expect((await focusStore(payload, 'x', 3, false, { action: 'load', user: 2 })).status).toBe(403)
  expect((await focusStore(payload, 'x', 3, false, { action: 'load', user: 3 })).status).toBe(403)
  expect(
    (
      await focusStore(payload, 'x', 3, true, {
        action: 'load',
        user: 3,
        space: 1,
        channel: 'general',
      })
    ).status,
  ).toBe(403)
  expect((await portalFocus({} as never)).status).toBe(401)
  expect(
    (
      await portalFocus({
        user: { collection: 'users' },
        headers: new Headers({
          host: 'x',
          origin: 'https://wrong',
          'content-type': 'application/json',
        }),
      } as never)
    ).status,
  ).toBe(403)
})
it('loads context only after verifying the private channel and tenant', async () => {
  const query = vi
    .fn()
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{ id: 1 }] })
    .mockResolvedValueOnce({ rows: [{ body: 'Prepare programs' }] })
  const p = { db: { pool: { query } } } as never
  expect(await focusContext(p, 5, 3, 18, 'general')).toBe('')
  expect(await focusContext(p, 5, 3, 18, 'dm-3-leo')).toBe('')
  expect(await focusContext(p, 5, 3, 18, 'dm-3-leo')).toContain('Prepare programs')
  expect(query.mock.calls[2][1]).toEqual([5, 3])
})
it('waitlists requests, promotes after cancellation and previews provider acceptance without network', () => {
  const req = vi.fn()
  vi.stubGlobal('fetch', req)
  render(<BookingDemo />)
  click('Check demo availability')
  click('Confirm demo appointment')
  click('Try as customer')
  click('Join practice waitlist')
  expect(screen.getByText(/Waitlisted/)).toBeTruthy()
  click('Cancel practice visit')
  expect(screen.getByText(/Ready for provider/)).toBeTruthy()
  click('Return to organizer')
  click('Review practice request')
  expect(screen.queryAllByRole('article')).toHaveLength(0)
  click('Confirm practice acceptance')
  expect(screen.queryAllByRole('article')).toHaveLength(1)
  expect(req).not.toHaveBeenCalled()
})
it('keeps overlapping requests in order and allows withdrawal or decline', () => {
  render(<BookingDemo />)
  click('Try as customer')
  click('Request provider approval')
  click('Request provider approval')
  expect(screen.getByText(/Waitlisted/)).toBeTruthy()
  fireEvent.click(screen.getAllByText('Withdraw practice request')[0])
  expect(screen.queryByText(/Waitlisted/)).toBeNull()
  click('Return to organizer')
  click('Decline practice request')
  expect(screen.queryByText(/Ready for provider/)).toBeNull()
})
