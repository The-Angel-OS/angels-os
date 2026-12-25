// @vitest-environment jsdom
import React from 'react'
import { it, expect, afterEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { BookingDemo } from '@/components/BookingDemo'
import { PrimerCard } from '@/components/PrimerPanel'
import { day } from '@/services/practiceDay'
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const click = (s: string) => fireEvent.click(screen.getByText(s))
const fields = {
  room: 'Hall',
  provider: 'Avery',
  capacity: '20',
  guests: '10',
  start: '10:00',
  duration: '60',
  buffer: '15',
  opens: '09:00',
  closes: '17:00',
}
const one = { id: 1, week: 1, start: 600, end: 660, from: 585, until: 675, guests: '10' }
const snapshot = { fields, bookings: [], requests: [one, { ...one, id: 4 }] }
it('accepts overlapping requests but rejects impossible times, duplicates, overflow and reversed queues', () => {
  expect(day.safeParse(snapshot).success).toBe(true)
  for (const invalid of [
    { id: 1 },
    { week: 13 },
    { guests: '21' },
    { from: 580 },
    { until: 1200 },
    { end: 590 },
    { id: 0 },
    { id: 2, owner: 2 },
  ]) {
    expect(
      day.safeParse({ ...snapshot, requests: [one, { ...one, id: 2, ...invalid }] }).success,
    ).toBe(false)
  }
  expect(
    day.safeParse({ ...snapshot, requests: snapshot.requests.slice().reverse() }).success,
  ).toBe(false)
  expect(
    day.safeParse({
      ...snapshot,
      requests: Array.from({ length: 25 }, (_, id) => ({ ...one, id: id + 1 })),
    }).success,
  ).toBe(false)
})
it('restores the queue in order and allocates a new id after resuming', async () => {
  const mock = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ revision: 'a', snapshot }))
    .mockResolvedValueOnce(Response.json({ revision: 'b' }))
  vi.stubGlobal('fetch', mock)
  render(<BookingDemo />)
  click('Resume saved day')
  await screen.findByText(/Request #4 .*Waitlisted/)
  click('Try as customer')
  click('Request provider approval')
  click('Save practice day')
  await screen.findByText(/Practice day saved/)
  expect(
    JSON.parse(mock.mock.calls[1][1].body).snapshot.requests.map((x: typeof one) => x.id),
  ).toEqual([1, 4, 5])
})
const props = { user: '3', origin: '', channel: 'dm-3-leo', space: '18' }
const brief = {
  user: 3,
  name: 'Harbor',
  pending: 6,
  checked: new Date().toISOString(),
  operations: { rooms: 2, orders: 1, uploads: 12, drafts: 9, uncovered: 3, undescribed: 4 },
}
it.each([
  ['Review drafts', 'publishing', 'Choose cover art for drafts', '3 · drafts', 'posts'],
  ['Review recent media', 'media', 'Review image descriptions', '4 · images', 'media'],
])(
  'shows evidence and previews without mutating for %s',
  async (question, topic, task, reason, path) => {
    const req = vi.fn().mockResolvedValueOnce(Response.json(brief))
    vi.stubGlobal('fetch', req)
    render(<PrimerCard {...props} question={question} />)
    click('Review ' + topic)
    await screen.findByText(task)
    expect(screen.getByText(new RegExp(reason))).toBeTruthy()
    expect(screen.getByText(/Open for review/).getAttribute('href')).toBe('/dashboard/' + path)
    click('Preview as focus')
    expect(screen.getByText('Confirm save')).toBeTruthy()
    click('Cancel')
    expect(req).toHaveBeenCalledTimes(1)
  },
)
it('withholds managerial recommendations in member and shared contexts', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValueOnce(Response.json({ ...brief, operations: null })),
  )
  const { rerender } = render(<PrimerCard {...props} question="Review drafts" />)
  click('Review publishing')
  await screen.findByText(/requires portal manager/)
  expect(screen.queryByText(/Choose cover/)).toBeNull()
  rerender(<PrimerCard {...props} channel="general" question="Review drafts" />)
  expect(screen.queryByText('Refresh overview')).toBeNull()
})
