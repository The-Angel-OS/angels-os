// @vitest-environment jsdom
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { render, cleanup, waitFor, fireEvent } from '@testing-library/react'
import Panel from '@/app/[locale]/(dashboard)/dashboard/guardian/[tool]/GuardianPanel'

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const stub = (path: string, html: string) => {
  const fetch = vi.fn(async () => ({
    ok: true,
    url: location.origin + '/api/guardian/' + path,
    headers: new Headers({ 'Content-Type': 'text/html' }),
    text: async () => html,
  }))
  vi.stubGlobal('fetch', fetch)
  return fetch
}
it('renders only the engineering section and preserves dashboard review links', async () => {
  stub(
    'bridge',
    '<h1>Other content</h1><section id="engineering"><h2>Queue</h2><a href="/api/guardian/reviews?id=123">Inspect</a><form method="post"><button>Change</button></form><script>alert(1)</script></section>',
  )
  const view = render(<Panel root="/dashboard" tool="engineering" readOnly />)
  expect((await view.findByText('Inspect')).getAttribute('href')).toBe(
    location.origin + '/dashboard/guardian/reviews?id=123',
  )
  expect(view.container.querySelector('form,script,h1')).toBeNull()
})
it('submits quest actions with the revision without leaving the dashboard', async () => {
  const fetch = stub(
    'quests',
    '<form method="post"><input type="hidden" name="revision" value="v1"><button name="action" value="accept">Join</button></form>',
  )
  const view = render(<Panel root="/dashboard" tool="quests" readOnly={false} />)
  fireEvent.click(await view.findByText('Join'))
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
  expect(fetch).toHaveBeenLastCalledWith(
    '/api/guardian/quests',
    expect.objectContaining({
      method: 'POST',
      body: new URLSearchParams('revision=v1&action=accept'),
    }),
  )
})
