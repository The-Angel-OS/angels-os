// @vitest-environment jsdom
import React from 'react'
import { it, expect, vi, afterEach } from 'vitest'
import { cleanup, render, screen, fireEvent } from '@testing-library/react'
import { Conversation } from '@/blocks/Conversation/Component'
// jsdom has no layout engine.
Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
afterEach(cleanup)
it('shows timed results inline without offering visitors private history', async () => {
  const request = vi.fn(async (_url: unknown, options?: RequestInit) => {
    const body = JSON.parse(String(options?.body))
    return Response.json(
      body.action === 'context'
        ? { portal: 'clearwater-cruisin', tenant: 5, owner: 0 }
        : {
            turn: {
              question: body.question,
              answer: 'Transcript matches',
              items: [
                { title: 'At the park', path: '/posts/park?t=521', second: 521, video: true },
              ],
            },
          },
    )
  })
  render(<Conversation request={request} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Dog park videos' }))
  expect((await screen.findByRole('link', { name: /8:41/ })).getAttribute('href')).toBe(
    '/posts/park?t=521',
  )
  expect(screen.queryByText('History')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: /New conversation/ }))
  expect(screen.queryByText('Transcript matches')).toBeNull()
})
it('reveals saved threads only after opening history and resumes the selected member thread', async () => {
  const thread = {
    id: 'a',
    title: 'Trip plan',
    revision: 1,
    archived: false,
    pinned: false,
    turns: [{ question: 'Question', answer: 'Saved answer', items: [] }],
  }
  const request = vi.fn(async (_url: unknown, options?: RequestInit) => {
    const body = JSON.parse(String(options?.body))
    return Response.json(
      body.action === 'context'
        ? { portal: 'platform', tenant: 1, owner: 3 }
        : body.action === 'list'
          ? { threads: [thread] }
          : thread,
    )
  })
  render(<Conversation request={request} />)
  const button = await screen.findByRole('button', { name: 'History' })
  expect(screen.queryByText('Trip plan')).toBeNull()
  fireEvent.click(button)
  fireEvent.click(await screen.findByRole('button', { name: 'Trip plan' }))
  expect(await screen.findByText('Saved answer')).toBeTruthy()
})
