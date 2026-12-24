// @vitest-environment jsdom
import React from 'react'
import { it, expect, afterEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { BookingDemo } from '@/components/BookingDemo'
import { day } from '@/services/practiceDay'
import { creditReview, creditStore } from '@/services/creditReview'
import { CreditDesk } from '@/components/CreditDesk'
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const click = (text: string) => fireEvent.click(screen.getByText(text))
const pick = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
it('confirms weekly practice visits, reschedules and cancels without network', () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  render(<BookingDemo />)
  click('Try as customer')
  pick('Weekly visits', '3')
  click('Review practice visits')
  expect(screen.getByRole('status').textContent).toContain('Weeks 1, 2, 3')
  click('Confirm practice visit')
  expect(screen.getAllByRole('article')).toHaveLength(3)
  fireEvent.click(screen.getAllByText('Reschedule practice visit')[1])
  pick('Starts', '13:00')
  click('Review practice visits')
  click('Confirm practice visit')
  expect(screen.getAllByRole('article')[1].textContent).toContain('13:00')
  fireEvent.click(screen.getAllByText('Cancel practice visit')[0])
  expect(screen.getAllByRole('article')).toHaveLength(2)
  expect(fetch).not.toHaveBeenCalled()
})
it('blocks an entire series on a later conflict or week overflow', () => {
  render(<BookingDemo />)
  pick('First week', '4')
  click('Check demo availability')
  click('Confirm demo appointment')
  pick('First week', '1')
  pick('Weekly visits', '5')
  expect(screen.getByRole('status').textContent).toContain('Week 4')
  expect((screen.getByText('Check demo availability') as HTMLButtonElement).disabled).toBe(true)
  pick('First week', '11')
  expect(screen.getByRole('status').textContent).toContain('12-week')
  expect(screen.getAllByRole('article')).toHaveLength(1)
})
it('validates new schedules and old snapshots', () => {
  const fields = {
    provider: 'A',
    room: 'B',
    capacity: '14',
    guests: '1',
    opens: '09:00',
    closes: '17:00',
    start: '10:00',
    duration: '60',
    buffer: '0',
  }
  const visit = { start: 600, from: 600, end: 660, until: 660, guests: '1' }
  const valid = (week: number) =>
    day.safeParse({ fields, bookings: [visit, { ...visit, week }] }).success
  expect(valid(2)).toBe(true)
  expect(valid(1)).toBe(false)
  expect(valid(13)).toBe(false)
})
it('rejects unauthorized and ambiguous requests before queries', async () => {
  const query = vi.fn(),
    db = { query }
  expect((await creditReview({} as never)).status).toBe(401)
  expect(
    (
      await creditStore(db, 1, 3, false, {
        action: 'review',
        request: 'f23794b4-ea8e-456f-94a2-57498d3387ed',
        outcome: 'corroborated',
      })
    ).status,
  ).toBe(403)
  for (const body of [
    { files: [1], consent: false },
    { files: [1, 1], consent: true },
    { files: [1], consent: true, site: 4 },
  ])
    expect(
      (await creditStore(db, 1, 3, false, { action: 'request', ...body }, 2)).status,
    ).toBeGreaterThan(399)
  expect(query).not.toHaveBeenCalled()
})
it('does not let reviewers attest their own requests and requires separate confirmation', async () => {
  const req = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        admin: true,
        user: 3,
        rows: [3, 4].map((owner_id) => ({
          id: String(owner_id),
          owner_id,
          media_id: owner_id,
          requested_at: new Date().toISOString(),
        })),
      }),
    )
  vi.stubGlobal('fetch', req)
  render(<CreditDesk />)
  click('Open review history')
  await screen.findByText('corroborated')
  click('corroborated')
  expect(screen.getByText(/Record/).textContent).toContain('#4')
  click('Cancel')
  expect(req).toHaveBeenCalledTimes(1)
})
