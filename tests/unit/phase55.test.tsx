// @vitest-environment jsdom
import React from 'react'
import { it, expect, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { SavedStories, storyIds } from '@/components/shop/SavedStories'
import { drivePlace } from '@/utilities/discovery'
afterEach(cleanup)
it('limits area links to known names and reads related titles', () => {
  expect(drivePlace('Ocala', 'Reddick')).toBe('Ocala')
  expect(drivePlace(['unknown'], 'Drive to Safety Harbor')).toBe('Safety Harbor')
  expect(drivePlace('unlisted', '')).toBeUndefined()
})
it('rejects malformed preferences', () => {
  expect(storyIds(null)).toEqual([])
  expect(storyIds([4, 4, 1])).toEqual([4, 1])
  for (const input of [true, [1, '2'], [0], Array(31).fill(2)])
    expect(() => storyIds(input)).toThrow()
})
it('saves only a selected ID, reopens on a second device and reads the quest count', async () => {
  let ids: number[] = []
  const item = { id: 42, slug: 'oak', title: 'Oak' }
  const request = async (path: string, init?: RequestInit) => {
    if (path.startsWith('/api/users')) return Response.json({ user: { id: 9 } })
    if (path.includes('walk-v1')) return Response.json({ value: { completed: 2 } })
    if (path.startsWith('/api/posts')) return Response.json({ docs: [{ ...item, tenant: 5 }] })
    if (!path.endsWith('stories-v1-5')) throw Error()
    if (init?.method === 'POST') {
      ids = JSON.parse(String(init.body)).value
      return Response.json({ doc: { value: ids } })
    }
    return Response.json({ value: ids })
  }
  const open = () => {
    render(
      <SavedStories
        request={request}
        walk
        tenant={5}
        candidates={[item]}
        href={(c) => '/posts/' + c.slug}
      />,
    )
    fireEvent.click(screen.getByText('Open account favorites'))
  }
  open()
  fireEvent.click(await screen.findByText('Save to account'))
  await screen.findByText('Account favorites updated.')
  expect(ids).toEqual([42])
  cleanup()
  open()
  expect((await screen.findByRole('link')).getAttribute('href')).toBe('/posts/oak')
  await screen.findByText(/2 \/ 3/)
  fireEvent.click(screen.getByText('Remove from account'))
  await screen.findByText('No account favorites yet.')
  expect(ids).toEqual([])
})
it('hides a mismatched portal and does not request account data on mount', async () => {
  let calls = 0
  const request = async (path: string) => {
    calls++
    return Response.json(
      path.includes('users')
        ? { user: { id: 4 } }
        : path.includes('preferences')
          ? { value: [1] }
          : { docs: [{ id: 1, title: 'Elsewhere', tenant: 2, slug: 'bad' }] },
    )
  }
  render(<SavedStories request={request} tenant={5} candidates={[]} href={(c) => c.slug} />)
  expect(calls).toBe(0)
  fireEvent.click(screen.getByText('Open account favorites'))
  await screen.findByText(/Story unavailable/)
  expect(screen.queryByText('Elsewhere')).toBeNull()
})
