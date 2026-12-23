// @vitest-environment jsdom
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { weeklyIntervals } from '@/services/facilityDesk'
import { ProviderOpenings } from '@/components/ProviderOpenings'
import { RoomDesk } from '@/components/RoomDesk'
vi.mock('@/services/guardianTurn', () => ({ pool: vi.fn() }))
vi.mock('@/services/merchantReview', () => ({ ownsLeoDM: vi.fn() }))
vi.mock('@/utilities/apiRateLimiter', () => ({ applyRateLimit: vi.fn() }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const now = Date.parse('2027-01-01T00:00:00Z')
const req = {
  title: 'Dance',
  kind: 'Space',
  room: 1,
  guests: 20,
  weeks: 3,
  zone: 'America/New_York',
  start: '2027-03-07T23:00:00.000Z',
  duration: 90,
  before: 15,
  after: 10,
}
it('retains 6 pm local time and buffers across spring forward', () => {
  const slots = weeklyIntervals(req, now)
  expect(slots).toHaveLength(3)
  expect(slots?.[1]).toMatchObject({
    start: '2027-03-14T22:00:00.000Z',
    from: '2027-03-14T21:45:00.000Z',
    until: '2027-03-14T23:40:00.000Z',
  })
})
it('rejects gaps, repeated hours, invalid zones, linked and oversized series', () => {
  for (const diff of [
    { start: '2027-03-07T07:30:00.000Z' },
    { start: '2027-10-31T05:30:00.000Z' },
    { zone: 'bad/zone' },
    { kind: 'Service' },
    { source: 8 },
    { weeks: 0 },
    { weeks: 13 },
    { weeks: 1.5 },
    { start: '2027-12-28T23:00:00.000Z' },
  ])
    expect(weeklyIntervals({ ...req, ...diff }, now)).toBeNull()
})
it('loads only public availability, clears stale results and distinguishes failure', async () => {
  const date = new Date()
  date.setDate(date.getDate() + 7)
  const day = date.toISOString().slice(0, 10)
  const f = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ date: day, slots: [{ time: '12:15', seatsLeft: 3 }] }))
    .mockResolvedValueOnce(Response.json({ date: day, slots: [] }))
    .mockRejectedValueOnce(Error())
  vi.stubGlobal('fetch', f)
  render(<ProviderOpenings />)
  fireEvent.change(screen.getByLabelText('Service date'), { target: { value: day } })
  const button = screen.getByText('Find provider times')
  fireEvent.click(button)
  await screen.findByText('12:15 · 3 left')
  expect(f.mock.calls[0][0]).toBe('/api/booking-ops/public-slots')
  expect(f.mock.calls[0][1].credentials).toBe('omit')
  fireEvent.change(screen.getByLabelText('Service minutes'), { target: { value: '90' } })
  expect(screen.queryByText('12:15 · 3 left')).toBeNull()
  fireEvent.click(button)
  await screen.findByText(/No openings returned/)
  fireEvent.click(button)
  await screen.findByText(/Could not load provider/)
})
it('invalidates a series preview when the count changes', async () => {
  const s = { from: req.start, until: req.start }
  const f = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        site: 1,
        owner: 2,
        rooms: [{ id: 1, name: 'Hall', capacity: 20 }],
        sources: [],
        bookings: [],
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ slot: s, series: [s, { from: '2027-03-14T22:00:00.000Z', until: s.until }] }),
    )
  vi.stubGlobal('fetch', f)
  render(<RoomDesk />)
  fireEvent.click(screen.getByText('Check room availability'))
  fireEvent.click(await screen.findByText(/Use smallest fit/))
  fireEvent.change(screen.getByLabelText('Reservation name'), { target: { value: 'Dance' } })
  fireEvent.change(screen.getByLabelText('Local start'), { target: { value: '2027-03-07T18:00' } })
  const repeat = screen.getByRole('combobox', { name: /Repeat/ })
  fireEvent.change(repeat, { target: { value: '2' } })
  fireEvent.click(screen.getByText('Check this time'))
  await screen.findByText('Confirm all 2 dates')
  expect(JSON.parse(f.mock.calls[1][1].body)).toMatchObject({ action: 'preview', weeks: 2 })
  fireEvent.change(repeat, { target: { value: '3' } })
  expect(screen.queryByText('Confirm all 2 dates')).toBeNull()
  expect(f).toHaveBeenCalledTimes(2)
})
