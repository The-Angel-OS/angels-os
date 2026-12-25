'use client'
import { ContinueExploring } from './ContinueExploring'
import React, { useRef, useState, useEffect } from 'react'
type Item = { id: number; title: string; slug: string }
type Requester = (path: string, init?: RequestInit) => Promise<Response>
export function storyIds(value: unknown): number[] {
  if (value == null) return []
  if (
    !Array.isArray(value) ||
    value.length > 30 ||
    !value.every((id) => Number.isSafeInteger(id) && id > 0)
  )
    throw Error()
  return [...new Set<number>(value)]
}
export function SavedStories({
  tenant,
  candidates,
  request,
  href,
  walk = false,
}: {
  tenant: number
  candidates: Item[]
  request: Requester
  href: (c: Item) => string
  walk?: boolean
}) {
  const [rows, show] = useState<Item[]>()
  const [ids, list] = useState<number[]>([])
  const [status, say] = useState('')
  const [busy, wait] = useState(false)
  const [progress, steps] = useState<number>()
  const [owner, identify] = useState('')
  const handle = useRef<AbortController | null>(null)
  useEffect(() => () => handle.current?.abort(), [])
  async function load(change?: { id: number; add: boolean }) {
    if (!Number.isSafeInteger(tenant) || tenant < 1) {
      say('Select a portal to continue.')
      return
    }
    handle.current?.abort()
    const ctrl = new AbortController()
    handle.current = ctrl
    const key = '/api/payload-preferences/portal-stories-v1-' + tenant
    async function get(path: string, init?: RequestInit) {
      if (ctrl.signal.aborted) throw Error()
      const res = await request(path, { cache: 'no-store', signal: ctrl.signal, ...init })
      if (!res.ok) throw Error()
      return res.json()
    }
    wait(true)
    say('Checking account…')
    try {
      const user = (await get('/api/users/me?depth=0')).user
      if (!user?.id) throw Error()
      if (change && String(user.id) !== owner) throw Error()
      const before = storyIds((await get(key)).value)
      const next = change
        ? change.add
          ? [...new Set([change.id, ...before])]
          : before.filter((id) => id !== change.id)
        : before
      if (next.length > 30) {
        say('Remove an account favorite first. The limit is 30.')
        return
      }
      const data = next.length
        ? await get(
            '/api/posts?limit=30&depth=0&select[title]=true&select[slug]=true&select[tenant]=true&where[tenant][equals]=' +
              tenant +
              '&where[access][equals]=public&where[_status][equals]=published&where[publishedOn][less_than_equal]=' +
              encodeURIComponent(new Date().toISOString()) +
              '&where[id][in]=' +
              next.join(','),
          )
        : { docs: [] }
      const visible: Item[] = next.flatMap((id) => {
        const doc = data.docs.find(
          (p: any) =>
            p.id === id &&
            Number(p.tenant) === tenant &&
            typeof p.title === 'string' &&
            typeof p.slug === 'string' &&
            /^[a-z0-9-]+$/i.test(p.slug),
        )
        return doc ? [{ id, title: doc.title, slug: doc.slug }] : []
      })
      if (change?.add && !visible.some((p) => p.id === change.id)) throw Error()
      if (change) {
        const result = await get(key, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value: next }),
        })
        if (JSON.stringify(result.doc?.value) !== JSON.stringify(next)) throw Error()
      }
      if (ctrl.signal.aborted) return
      identify(String(user.id))
      list(next)
      show(visible)
      say(change ? 'Account favorites updated.' : '')
      if (walk) {
        steps(undefined)
        const value = await get('/api/payload-preferences/clearwater-walk-v1')
          .then((r) => r.value?.completed ?? 0)
          .catch(() => null)
        if (!ctrl.signal.aborted && Number.isInteger(value) && value >= 0 && value <= 3)
          steps(value)
      }
    } catch {
      if (!ctrl.signal.aborted) {
        show(undefined)
        steps(undefined)
        say('Sign in or refresh to check account favorites. Device saves are unchanged.')
      }
    } finally {
      if (!ctrl.signal.aborted) wait(false)
    }
  }
  const action = (id: number, add: boolean) => (
    <button
      type="button"
      disabled={busy}
      style={{ textDecoration: 'underline', padding: '8px' }}
      onClick={() => load({ id, add })}
    >
      {add ? 'Save to account' : 'Remove from account'}
    </button>
  )
  return (
    <section aria-label="Account favorites" style={{ paddingBlock: 10 }}>
      <button
        type="button"
        disabled={busy}
        style={{ textDecoration: 'underline' }}
        onClick={() => load()}
      >
        {rows ? 'Refresh account favorites' : 'Open account favorites'}
      </button>
      <p role="status">{status}</p>
      {rows && (
        <>
          <ContinueExploring
            rows={rows}
            tenant={tenant}
            walk={walk}
            request={request}
            href={href}
            progress={progress}
          />
          <p>Shared across your devices for this portal. Only story IDs are saved.</p>
          {walk && (
            <p>
              Clearwater field walk · {progress === undefined ? 'Unavailable' : progress + ' / 3'}{' '}
              {progress === 3 ? '★ Clearwater storyteller' : ''}
            </p>
          )}
          {!ids.length && <p>No account favorites yet.</p>}
          {ids.map((id) => {
            const item = rows.find((p) => p.id === id)
            return (
              <div key={id}>
                {item && item === rows[0] ? (
                  'Most recent'
                ) : item ? (
                  <a style={{ textDecoration: 'underline' }} href={href(item)}>
                    {item.title}
                  </a>
                ) : (
                  'Story unavailable'
                )}{' '}
                {action(id, false)}
              </div>
            )
          })}
          {candidates
            .filter((c) => !ids.includes(c.id))
            .map((c) => (
              <div key={c.id}>
                {c.title} {action(c.id, true)}
              </div>
            ))}
        </>
      )}
    </section>
  )
}
