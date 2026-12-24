// @vitest-environment jsdom
import React from 'react'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { it, expect, afterEach, vi } from 'vitest'
import { RoomDesk } from '@/components/RoomDesk'
import { Suitcase } from '@/app/[locale]/(dashboard)/dashboard/my-nimue/Suitcase'
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
it('rehearses a complete practice day without contacting a live service', () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  render(<RoomDesk />)
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
  const type = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  click('Try demo facility')
  type('Room name', 'Chapel')
  type('Seats', '10')
  expect(screen.getByRole('status').textContent).toContain('capacity')
  type('Guests', '8')
  type('Starts', '09:00')
  expect(screen.getByRole('status').textContent).toContain('hours')
  type('Starts', '10:00')
  click('Check demo availability')
  expect(screen.getByRole('status').textContent).toContain('Chapel held 09:45')
  click('Confirm demo appointment')
  expect(screen.getByRole('status').textContent).toContain('Provider already booked')
  type('Starts', '11:00')
  expect(screen.getByRole('status').textContent).toContain('Room busy')
  click('Move demo booking')
  type('Starts', '13:00')
  click('Check demo availability')
  click('Confirm demo appointment')
  expect(screen.getByText(/Chapel · 8 guests/).textContent).toContain('13:00')
  click('Release demo booking')
  expect(screen.getByRole('status').textContent).toContain('released')
  click('Reset demo')
  click('Exit demo')
  expect(fetch).not.toHaveBeenCalled()
})
it('keeps missing credits separate from owner-confirmed imports', () => {
  const item = { channels: ['photos'], bytes: 80, uploadedAt: '2026-01-01' }
  render(
    <Suitcase
      site={1}
      space={2}
      items={[
        { ...item, mediaId: 5, ownership: 'review' },
        { ...item, mediaId: 6, ownership: 'verified', restored: true },
      ]}
    />,
  )
  expect(screen.getByText(/Restored with owner confirmation/).textContent).toContain('(1)')
  expect(document.querySelector('#ownership-review')?.textContent).toContain('Media 5')
  expect(document.querySelector('#ownership-review')?.textContent).not.toContain('Media 6')
})
