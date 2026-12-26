'use client'
import React, { useState, useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'

type Scope = {
  portal: string
  role: string
  canEdit: boolean
  id?: number
  title?: string
  revision?: string
}
type ImageRow = { id: number; url: string; name: string }
type Props = { userId?: string; tenantId?: string; spaceId?: string; channel?: string }
export function LeoScope(p: Props) {
  const path = usePathname() || '/'
  const slug = path.match(/^\/(?:[a-z]{2}\/)?posts\/([\w-]+)\/?$/)?.[1]
  if (!p.userId || !p.tenantId || !p.spaceId || !p.channel) return null
  return (
    <Context
      key={[path, p.userId, p.tenantId, p.spaceId, p.channel].join(':')}
      {...p}
      slug={slug}
    />
  )
}
function Context(p: Props & { slug?: string }) {
  const [scope, set] = useState<Scope>(),
    [error, say] = useState(''),
    [busy, lock] = useState(false)
  const [rows, list] = useState<ImageRow[]>(),
    [ids, pick] = useState<number[]>([])
  const d = p.slug?.match(/^(\d\d)(\d\d)(\d\d)-/)
  const [date, change] = useState(d ? '20' + d[1] + '-' + d[2] + '-' + d[3] : '')
  const modal = useRef<HTMLDialogElement>(null)
  const request = React.useCallback(
    async (action: string, extra: object = {}) => {
      const r = await fetch('/api/leo/gallery-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          owner: p.userId,
          tenant: p.tenantId,
          space: p.spaceId,
          channel: p.channel,
          slug: p.slug,
          ...extra,
        }),
      })
      if (!r.ok) throw Error()
      return r.json()
    },
    [p.slug, p.userId, p.tenantId, p.spaceId, p.channel],
  )
  useEffect(() => {
    let current = true
    void request('view')
      .then((v) => {
        if (current) set(v)
      })
      .catch(() => {
        if (current) say('Context unavailable')
      })
    return () => {
      current = false
    }
  }, [request])
  async function run(action: 'preview' | 'approve') {
    if (!scope || busy) return
    lock(true)
    say('')
    try {
      const v = await request(action, { date, id: scope.id, revision: scope.revision, ids })
      if (action === 'preview') {
        list(v.images)
        pick([])
        say(
          v.total > 40
            ? 'Showing eligible images from the first 40 matches.'
            : v.images.length
              ? ''
              : 'No new matching photos.',
        )
      } else if (v.id === scope.id && v.count === ids.length) window.location.reload()
    } catch {
      list(undefined)
      pick([])
      say('Could not verify this selection. Reload and check the post before retrying.')
    } finally {
      lock(false)
    }
  }
  if (!scope) return <small role="status">{error || 'Checking portal…'}</small>
  return (
    <div className="shrink-0 px-3 py-2 text-xs border-b border-border">
      <strong>{scope.portal}</strong> · {scope.role.replaceAll('_', ' ')}
      {scope.title && (
        <div className="truncate" title={scope.title}>
          {scope.title}
        </div>
      )}
      {scope.id && scope.canEdit && (
        <>
          <button
            className="underline py-1 text-primary"
            onClick={() => modal.current?.showModal()}
          >
            Review gallery photos
          </button>
          <dialog
            ref={modal}
            className="m-auto rounded-xl bg-card text-card-foreground border p-4 max-h-[85dvh] w-[min(94vw,42rem)] backdrop:bg-black/60"
          >
            <button className="float-right p-2" onClick={() => modal.current?.close()}>
              Close
            </button>
            <h2 className="text-lg font-bold">Add a gallery</h2>
            <p className="my-2">
              {scope.portal} · {scope.title}
            </p>
            <p>
              Choose your photos by filename date. Check the location visually. Existing galleries
              stay in place.
            </p>
            <label>
              Date{' '}
              <input
                type="date"
                className="border rounded p-2"
                disabled={busy}
                value={date}
                onChange={(e) => {
                  change(e.target.value)
                  pick([])
                  list(undefined)
                  say('')
                }}
              />
            </label>
            <button
              className="p-3 underline"
              disabled={!date || busy}
              onClick={() => run('preview')}
            >
              Find photos
            </button>
            <p role="status">{busy ? 'Checking…' : error}</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {rows?.map((m) => (
                <button
                  key={m.id}
                  disabled={busy}
                  className="rounded border p-1 break-all aria-pressed:ring-2 ring-primary"
                  aria-pressed={ids.includes(m.id)}
                  onClick={() =>
                    pick(ids.includes(m.id) ? ids.filter((i) => i !== m.id) : [...ids, m.id])
                  }
                >
                  <img alt={m.name} src={m.url} className="aspect-square object-contain w-full" />
                  {ids.includes(m.id) ? '✓ ' + (ids.indexOf(m.id) + 1) + ' · ' : ''}
                  {m.name}
                </button>
              ))}
            </div>
            <button
              className="sticky bottom-0 mt-4 rounded bg-primary text-primary-foreground p-3 disabled:opacity-60"
              disabled={!ids.length || busy}
              onClick={() => run('approve')}
            >
              Publish gallery with {ids.length} selected photos
            </button>
          </dialog>
        </>
      )}
    </div>
  )
}
