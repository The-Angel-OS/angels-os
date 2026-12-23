// @vitest-environment jsdom
import React from 'react'
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react'
import { it, expect, afterEach, vi } from 'vitest'
import { RoomDesk } from '@/components/RoomDesk'
import { RoomChanges } from '@/components/RoomChanges'
import { localStamp } from '@/components/RoomWeek'
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
it('filters occupied rooms including setup and checks seat limits without writing', async () => {
  const t = new Date()
  t.setDate(t.getDate() + 4)
  t.setHours(12, 0, 0, 0)
  const day = localStamp(t.toISOString()).slice(0, 10)
  const f = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ date: day, slots: [{ time: '12:00', seatsLeft: 2 }] }))
    .mockResolvedValueOnce(
      Response.json({
        site: 1,
        owner: 2,
        rooms: [
          { id: 1, name: 'Busy', capacity: 8 },
          { id: 2, name: 'Quiet', capacity: 10 },
        ],
        sources: [],
        bookings: [
          {
            id: 3,
            room_id: 1,
            booked_from: new Date(+t - 3600000).toISOString(),
            booked_until: new Date(+t - 60000).toISOString(),
            kind: 'Space',
            title: 'Lunch',
          },
        ],
      }),
    )
  vi.stubGlobal('fetch', f)
  render(<RoomDesk />)
  fireEvent.change(screen.getByLabelText('Service date'), { target: { value: day } })
  fireEvent.click(screen.getByText('Find provider times'))
  fireEvent.click(await screen.findByLabelText('Compare rooms at 12:00'))
  const panel = within(await screen.findByLabelText('Matching rooms'))
  expect(panel.queryByText(/Busy/)).toBeNull()
  fireEvent.click(panel.getByText(/Quiet/))
  fireEvent.change(screen.getByLabelText('People'), { target: { value: '3' } })
  expect(panel.getByText(/fewer seats/)).toBeTruthy()
  expect((screen.getByText('Check this time') as HTMLButtonElement).disabled).toBe(true)
  expect(f).toHaveBeenCalledTimes(2)
  expect(JSON.parse(f.mock.calls[1][1].body).action).toBe('load')
})
it('requires preview and separate confirmation before releasing following dates', async () => {
  const prior = ['2030-01-01T12:00:00.000Z', '2030-01-08T12:00:00.000Z']
  const f = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ prior, proof: 'preview', expires: 22 }))
    .mockResolvedValueOnce(Response.json({ updated: 2 }))
  vi.stubGlobal('fetch', f)
  const done = vi.fn()
  render(<RoomChanges site={1} owner={2} id={5} series done={done} />)
  fireEvent.click(screen.getByText('Manage weekly dates'))
  fireEvent.change(screen.getByLabelText('Dates'), { target: { value: 'following' } })
  fireEvent.change(screen.getByLabelText('Change'), { target: { value: 'release' } })
  fireEvent.click(screen.getByText('Preview changes'))
  const confirm = await screen.findByText(/Confirm release/)
  expect(f).toHaveBeenCalledTimes(1)
  expect(JSON.parse(f.mock.calls[0][1].body)).toMatchObject({
    action: 'manage',
    operation: 'release',
    scope: 'following',
  })
  fireEvent.click(confirm)
  await vi.waitFor(() => expect(done).toHaveBeenCalledWith(2))
  expect(JSON.parse(f.mock.calls[1][1].body)).toMatchObject({ action: 'apply', proof: 'preview' })
})
