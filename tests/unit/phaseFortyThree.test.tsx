// @vitest-environment jsdom
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { roomRequest } from '@/components/roomRequest'
import { PrimerCard } from '@/components/PrimerPanel'
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const now = new Date(2026, 11, 31, 16)
const question = 'Plan a room for 80 people tomorrow at 6 pm for 90 minutes'
it('interprets local calendar days, noon, midnight and duration', () => {
  expect(roomRequest(question, now)).toEqual({
    start: '2027-01-01T18:00',
    people: '80',
    minutes: '90',
  })
  expect(
    roomRequest('Help me plan a space for 2 guests 2027-01-04 at 12:15 am for 2 hours.', now),
  ).toMatchObject({ start: '2027-01-04T00:15', minutes: '120' })
  expect(roomRequest('Plan a room for 5 guests tomorrow at 12pm', now)?.start).toBe(
    '2027-01-01T12:00',
  )
})
it('rejects impossible, ambiguous, past or excessive requests', () => {
  for (const tail of [
    'tomorrow at 6',
    'today at 2pm',
    '2027-02-29 at 5pm',
    'tomorrow at 3 pm for 25 hours',
    'tomorrow at 6pm and confirm',
  ])
    expect(roomRequest('Plan a room for 2 guests ' + tail, now)).toBeUndefined()
})
it('suggests the smallest fit privately, without booking or loading until asked', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(
    Response.json({
      site: 1,
      owner: 2,
      rooms: [
        { id: 1, capacity: 150, name: 'Hall' },
        { id: 2, capacity: 80, name: 'Garden' },
        { id: 3, capacity: 40, name: 'Study' },
      ],
      sources: [],
      bookings: [],
    }),
  )
  vi.stubGlobal('fetch', fetcher)
  const props = { question, space: '1', origin: '', user: '2' }
  const view = render(<PrimerCard {...props} channel="community" />)
  expect(screen.queryByText('Plan a booking')).toBeNull()
  view.rerender(<PrimerCard {...props} channel="dm-2-leo" />)
  expect(fetcher).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Check room availability'))
  fireEvent.click(await screen.findByRole('button', { name: /Use smallest fit.*Garden/ }))
  expect((screen.getByLabelText('People') as HTMLInputElement).value).toBe('80')
  expect((screen.getAllByLabelText('Duration (min)').at(-1) as HTMLInputElement).value).toBe('90')
  expect((screen.getByLabelText('Local start') as HTMLInputElement).value.endsWith('T18:00')).toBe(
    true,
  )
  fireEvent.change(screen.getByLabelText('People'), { target: { value: '81' } })
  expect(screen.getByText(/Selected room is too small/)).toBeTruthy()
  expect(screen.getByRole('button', { name: /Use smallest fit.*Hall/ })).toBeTruthy()
  expect(fetcher).toHaveBeenCalledTimes(1)
})
