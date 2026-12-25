'use client'
import { Briefing } from './WatchMemory'
import React, { useEffect, useRef, useState } from 'react'
type Story = { id: number; slug: string; title: string }
type Requester = (path: string, init?: RequestInit) => Promise<Response>
export function ContinueExploring({
  rows,
  tenant,
  walk,
  request,
  href,
  progress,
}: {
  rows: Story[]
  tenant: number
  walk: boolean
  request: Requester
  href: (item: Story) => string
  progress?: number
}) {
  const [suggestions, set] = useState<Story[]>()
  const [message, say] = useState('')
  const task = useRef<AbortController | null>(null)
  const first = rows[0]
  const [interest, pick] = useState('')
  const place =
    interest ||
    (walk && first
      ? ['Reddick', 'Ocala', 'Clearwater', 'Safety Harbor', 'Flemington', 'I-75'].find((p) =>
          first.title.toLowerCase().includes(p.toLowerCase()),
        )
      : undefined)
  useEffect(() => {
    set(undefined)
    say('')
    return () => task.current?.abort()
  }, [rows, tenant, interest])
  async function more() {
    task.current?.abort()
    const controller = new AbortController()
    task.current = controller
    say('Looking for stories…')
    const base =
      '/api/posts?depth=0&limit=12&sort=-publishedOn&select[slug]=true&select[title]=true&select[tenant]=true&where[tenant][equals]=' +
      tenant +
      '&where[_status][equals]=published&where[access][equals]=public&where[publishedOn][less_than_equal]=' +
      encodeURIComponent(new Date().toISOString())
    try {
      const res = await request(
        base + (place ? '&where[title][like]=' + encodeURIComponent(place) : ''),
        { signal: controller.signal, cache: 'no-store' },
      )
      if (!res.ok) throw Error()
      const result = await res.json()
      const next: Story[] = result.docs
        .filter(
          (p: Story & { tenant: number }) =>
            Number(p.tenant) === tenant &&
            Number.isSafeInteger(p.id) &&
            typeof p.title === 'string' &&
            typeof p.slug === 'string' &&
            /^[a-z0-9-]+$/i.test(p.slug) &&
            !rows.some((s) => s.id === p.id) &&
            (!place || p.title.toLowerCase().includes(place.toLowerCase())),
        )
        .slice(0, 3)
      if (controller.signal.aborted) return
      set(next)
      say(next.length ? '' : 'No more matching stories right now.')
    } catch {
      if (!controller.signal.aborted) say('Stories unavailable. Try again.')
    }
  }
  return (
    <section
      aria-label="Continue exploring"
      style={{ marginBlock: 12, border: '1px solid #64748b', borderRadius: 12, padding: 16 }}
    >
      <h3 style={{ fontWeight: 700 }}>Continue exploring</h3>
      <Briefing
        key={tenant}
        walk={walk}
        tenant={tenant}
        request={request}
        href={href}
        pick={pick}
      />
      {first ? (
        <p>
          Most recently saved ·{' '}
          <a style={{ textDecoration: 'underline' }} href={href(first)}>
            {first.title}
          </a>
        </p>
      ) : (
        <p>Save a story to start your list.</p>
      )}
      {walk && progress !== undefined && (
        <p>
          {
            [
              'Next step · Street storyteller',
              'Next step · Ten quiet seconds',
              'Next step · Director’s cut',
              'Field walk complete',
            ][progress]
          }
        </p>
      )}
      <button
        type="button"
        style={{ paddingBlock: 10, textDecoration: 'underline' }}
        onClick={more}
      >
        {interest
          ? 'More about ' + interest
          : place
            ? 'More drives around ' + place
            : 'Find recent stories'}
      </button>
      <p role="status">{message}</p>
      {suggestions?.map((s) => (
        <p key={s.id}>
          <a style={{ textDecoration: 'underline' }} href={href(s)}>
            {s.title}
          </a>
        </p>
      ))}
      <p style={{ fontSize: '0.85em', marginTop: 8 }}>
        In your private Leo chat, ask “Show my saved stories”
        {walk ? ' or “Show my quest progress”' : ''}.
      </p>
    </section>
  )
}
