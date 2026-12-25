'use client'
import { SavedStories } from './SavedStories'
import React, { useEffect, useState } from 'react'
type Card = { id: number; title: string; slug: string; date: string; image: string }
export function DiscoveryCards({
  cards,
  portal,
  tenant,
}: {
  cards: Card[]
  portal: string
  tenant?: number
}) {
  const key = 'portal.favorites.v1.' + portal
  const [saved, setSaved] = useState<Card[]>([])
  const [ready, readyNow] = useState(false)
  const [alert, message] = useState('')
  useEffect(() => {
    try {
      const rows = JSON.parse(localStorage.getItem(key) || '[]')
      if (!Array.isArray(rows)) throw Error()
      setSaved(
        rows
          .filter(
            (c) =>
              c &&
              Number.isSafeInteger(c.id) &&
              typeof c.title === 'string' &&
              typeof c.slug === 'string' &&
              /^[a-z0-9-]+$/i.test(c.slug),
          )
          .slice(0, 30),
      )
      readyNow(true)
    } catch {
      message('Saved stories unavailable in this browser.')
    }
  }, [key])
  function toggle(card: Card) {
    const exists = saved.some((s) => s.id === card.id)
    if (!exists && saved.length >= 30) {
      message('Remove a saved story before adding another.')
      return
    }
    const next = exists ? saved.filter((s) => s.id !== card.id) : [{ ...card, image: '' }, ...saved]
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setSaved(next)
      message(exists ? 'Removed from favorites.' : 'Saved on this browser.')
    } catch {
      message('Browser storage unavailable.')
    }
  }
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map((c, i) => {
          const marked = saved.some((s) => s.id === c.id)
          return (
            <article
              key={c.id}
              className="flex flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900 hover:border-amber-300"
            >
              <a className="flex-1 focus-visible:ring-2" href={'/posts/' + c.slug}>
                {c.image && (
                  <img
                    loading="lazy"
                    src={c.image}
                    alt=""
                    className="w-full aspect-video object-cover"
                  />
                )}
                <div className="p-4">
                  <p className="text-xs text-amber-300">
                    {i === 0 ? 'Daily pick' : 'From the archive'} · {c.date}
                  </p>
                  <h3 className="mt-2 text-base font-semibold">{c.title}</h3>
                </div>
              </a>
              <button
                type="button"
                disabled={!ready}
                aria-pressed={marked}
                onClick={() => toggle(c)}
                className="mx-4 mb-4 rounded-lg border border-slate-600 p-2 text-sm hover:bg-slate-800"
              >
                {marked ? '★ Saved' : '☆ Save story'}
              </button>
            </article>
          )
        })}
      </div>
      <div className="mt-3 text-sm">
        <p role="status">{alert}</p>
        <details>
          <summary className="cursor-pointer py-2">
            Favorites on this browser ({saved.length})
          </summary>
          <p>
            Saved links stay on this device and are visible to anyone using this browser profile.
          </p>
          {saved.map((c) => (
            <div key={c.id} className="flex justify-between gap-3 py-2">
              <a className="underline" href={'/posts/' + c.slug}>
                {c.title}
              </a>
              <button type="button" onClick={() => toggle(c)}>
                Remove
              </button>
            </div>
          ))}
        </details>
        {tenant && (
          <SavedStories
            tenant={tenant}
            walk={portal === 'clearwater-cruisin'}
            request={(url, init) => fetch(url, init)}
            href={(p) => '/posts/' + p.slug}
            candidates={Array.from(new Map([...cards, ...saved].map((c) => [c.id, c])).values())}
          />
        )}
      </div>
    </>
  )
}
