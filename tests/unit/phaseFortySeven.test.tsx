// @vitest-environment jsdom
import React from 'react'
import { it, expect, afterEach, vi } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { Suitcase } from '@/app/[locale]/(dashboard)/dashboard/my-nimue/Suitcase'
import { BookingDemo } from '@/components/BookingDemo'
import { PrimerCard } from '@/components/PrimerPanel'
import { practiceDay, practiceStore, day } from '@/services/practiceDay'
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const fields = {
  provider: 'Avery',
  room: 'Hall',
  capacity: '12',
  guests: '8',
  start: '10:00',
  duration: '60',
  buffer: '15',
  opens: '09:00',
  closes: '17:00',
}
const b = { start: 600, end: 660, from: 585, until: 675, guests: '8' }
it('enforces ordered intervals including cleanup, capacity and hours', () => {
  const valid = (bookings: unknown[]) => day.safeParse({ fields, bookings }).success
  expect(valid([b])).toBe(true)
  expect(valid([b, b])).toBe(false)
  expect(valid([{ ...b, guests: '15' }])).toBe(false)
  expect(valid([{ ...b, from: 510, until: 750 }])).toBe(false)
  expect(valid([b, { ...b, start: 660, end: 720, from: 645, until: 735 }])).toBe(false)
})
it('denies anonymous and cross-origin requests and ignores no extra identity fields', async () => {
  expect((await practiceDay({} as never)).status).toBe(401)
  expect(
    (
      await practiceDay({
        user: { collection: 'users' },
        headers: new Headers({
          host: 'site',
          origin: 'https://another',
          'content-type': 'application/json',
        }),
      } as never)
    ).status,
  ).toBe(403)
  const query = vi.fn()
  expect((await practiceStore({ query }, 1, 3, { action: 'load', site: 5 })).status).toBe(400)
  expect(query).not.toHaveBeenCalled()
})
it('requires fresh consent for a changed list of files', () => {
  const items = [3, 7].map((mediaId) => ({
    channels: ['photos'],
    bytes: 10,
    uploadedAt: '2026-01-01',
    mediaId,
    ownership: 'review',
  }))
  render(<Suitcase site={1} space={2} items={items} />)
  fireEvent.click(screen.getByLabelText('Select media 3'))
  const button = screen.getByText('Download review request') as HTMLButtonElement
  expect(button.disabled).toBe(true)
  fireEvent.click(screen.getByLabelText(/I created these files/))
  expect(button.disabled).toBe(false)
  fireEvent.click(screen.getByLabelText('Select media 7'))
  expect(button.disabled).toBe(true)
})
it('keeps ownership guidance in private chat on a trusted portal', () => {
  const props = {
    space: '1',
    channel: 'dm-3-leo',
    user: '3',
    origin: 'https://www.spacesangels.com',
    question: 'Review file ownership',
  }
  const { rerender } = render(<PrimerCard {...props} />)
  expect(screen.getByRole('link').getAttribute('href')).toBe(
    props.origin + '/dashboard/my-nimue#my-files',
  )
  rerender(<PrimerCard {...props} channel="general" />)
  expect(screen.queryByRole('link')).toBeNull()
  rerender(<PrimerCard {...props} origin="https://untrusted.example" />)
  expect(screen.queryByRole('link')).toBeNull()
})
it('restores saved appointments and surfaces stale changes', async () => {
  const req = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ revision: 'abc', snapshot: { fields, bookings: [b] } }))
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
  vi.stubGlobal('fetch', req)
  render(<BookingDemo />)
  fireEvent.click(screen.getByText('Resume saved day'))
  await screen.findByText(/Saved day resumed/)
  fireEvent.click(screen.getByText('Save practice day'))
  await screen.findByText(/different version/)
  expect(req.mock.calls[1][0]).toBe('/api/practice-day')
  expect(JSON.parse(req.mock.calls[1][1].body)).toEqual({
    action: 'save',
    revision: 'abc',
    snapshot: { fields, bookings: [b], requests: [] },
  })
})
