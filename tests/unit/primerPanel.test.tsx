// @vitest-environment jsdom
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, fireEvent, screen } from '@testing-library/react'
import { PrimerCard } from '../../src/components/PrimerPanel'

const props = {
  space: '10',
  channel: 'dm-9-leo',
  user: '9',
  question: 'Compare my Printify shipping',
  origin: '',
}
const card = {
  kind: 'delivery-price',
  version: 1,
  items: [{ title: 'Example', price: 1411, cost: 1129, rates: [399, 495] }],
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
it('does not render a control for unrelated channels or prompts', () => {
  const view = render(<PrimerCard {...props} channel="general" />)
  expect(view.container.childElementCount).toBe(0)
  view.rerender(<PrimerCard {...props} question="Hello" />)
  expect(view.container.childElementCount).toBe(0)
})
it('loads on request, recalculates locally, and clears on portal change', async () => {
  const fetcher = vi.fn(async () => ({ ok: true, json: async () => card }))
  vi.stubGlobal('fetch', fetcher)
  render(<PrimerCard {...props} />)
  expect(fetcher).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Try a different price'))
  await screen.findByText('$1.17 short', {}, { timeout: 10000 })
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '15.28' } })
  expect(screen.getByText('Break-even')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('US shipping'), { target: { value: '495' } })
  expect(screen.getByText('$0.96 short')).toBeTruthy()
  expect(fetcher).toHaveBeenCalledTimes(1)
  fireEvent(window, new Event('nimue:portal'))
  expect(screen.queryByText('$0.96 short')).toBeNull()
})
it('blocks credentials on unsupported origins', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  render(<PrimerCard {...props} origin="https://example.org" token={() => 'fixture'} />)
  fireEvent.click(screen.getByText('Try a different price'))
  expect(fetcher).not.toHaveBeenCalled()
  expect(screen.getByRole('status').textContent).toContain('manager access')
})

it('builds a draft only after selection and explicit confirmation', async () => {
  const card = {
    version: 1,
    kind: 'photo-day',
    items: [{ id: 12, clock: 'taken', time: '08:30', image: 'data:image/jpeg;base64,YQ==' }],
    total: 1,
    canDraft: true,
  }
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, json: async () => card })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ draft: 23 }) })
  vi.stubGlobal('fetch', fetcher)
  render(<PrimerCard {...props} question="Leo, show me yesterday." />)
  expect(fetcher).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Show my photos'))
  fireEvent.click(await screen.findByLabelText('Photo 12 at 08:30'))
  expect(fetcher).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText('Create draft with 1 photo'))
  await screen.findByText(/Review draft #23/)
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ action: 'draft', ids: [12] })
})
