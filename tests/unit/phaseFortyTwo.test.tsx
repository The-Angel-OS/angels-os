// @vitest-environment jsdom
import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { Week, moveDay, monday, localStamp } from '@/components/RoomWeek'
import { RoomDesk } from '@/components/RoomDesk'
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const week = monday()
const date = new Date(moveDay(week, 3))
date.setHours(23, 30, 0, 0)
const start = date.toISOString()
const finish = new Date(+date + 3600000).toISOString()
const item = { kind: 'Event', title: 'Supper', guests: 30, id: 1, start, finish }
it('shows a cross-midnight reservation on both days and identifies the linked event', () => {
  const go = vi.fn()
  render(
    <Week
      week={week}
      go={go}
      entries={[item]}
      blocks={[
        {
          id: 3,
          room_id: 1,
          source_id: 1,
          kind: 'Event',
          title: 'Dinner',
          booked_from: start,
          booked_until: finish,
        },
      ]}
      roomName={() => 'Hall'}
      link={vi.fn()}
      truncated={false}
    />,
  )
  expect(screen.getAllByText('Hall', { exact: false }).length).toBe(3)
  expect(screen.getByRole('button', { name: /Supper/ }).hasAttribute('disabled')).toBe(true)
  fireEvent.click(screen.getByLabelText('Next week'))
  expect(go).toHaveBeenCalledWith(moveDay(week, 7))
  expect(localStamp(start).slice(-5)).toBe('23:30')
})
it('links only after an explicit selection and checks another room before offering confirmation', async () => {
  const future = new Date(moveDay(week, 6))
  future.setHours(23, 58, 0, 0)
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(week))
  const target = {
    ...item,
    start: future.toISOString(),
    finish: new Date(+future + 3600000).toISOString(),
  }
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        site: 5,
        owner: 2,
        rooms: [
          { name: 'Hall', id: 1, capacity: 40 },
          { name: 'Chapel', id: 2, capacity: 40 },
        ],
        sources: [target],
        bookings: [],
      }),
    )
    .mockResolvedValueOnce(
      Response.json(
        { error: 'Busy', choices: [{ id: 2, name: 'Chapel', start: target.start }] },
        { status: 409 },
      ),
    )
    .mockResolvedValueOnce(
      Response.json({
        proof: 'mock',
        expires: 5,
        slot: { from: target.start, until: target.finish },
      }),
    )
  vi.stubGlobal('fetch', fetcher)
  render(<RoomDesk />)
  fireEvent.click(screen.getByText('Check room availability'))
  fireEvent.click(await screen.findByRole('button', { name: /Supper/ }))
  fireEvent.change(screen.getByRole('combobox', { name: /Room/ }), { target: { value: '1' } })
  fireEvent.click(screen.getByText('Check this time'))
  fireEvent.click(await screen.findByRole('button', { name: /Chapel/ }))
  expect(screen.queryByText('Confirm room reservation')).toBeNull()
  fireEvent.click(screen.getByText('Check this time'))
  await screen.findByText('Confirm room reservation')
  expect(fetcher).toHaveBeenCalledTimes(3)
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).toMatchObject({
    source: 1,
    room: 2,
    action: 'preview',
    start: target.start,
  })
  fireEvent.change(screen.getByLabelText('People'), { target: { value: '31' } })
  expect(screen.queryByText('Confirm room reservation')).toBeNull()
})
