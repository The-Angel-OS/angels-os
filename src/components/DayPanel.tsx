'use client'
import { useRef, useState, useEffect } from 'react'
import { decodeDay, localDay, type DayPage } from './photoDay'
type Props = {
  intent: string
  space: string
  channel: string
  origin: string
  token?: () => string | null | undefined
}
const control = {
  padding: '9px 12px',
  minHeight: 42,
  color: '#c1f4e6',
  background: '#183d47',
  border: '1px solid #578790',
  borderRadius: 10,
  font: 'inherit',
  cursor: 'pointer',
}
export function DayPanel({ intent, space, channel, origin, token }: Props) {
  const [date, setDate] = useState(() => localDay(intent))
  const [page, setPage] = useState(0)
  const [data, show] = useState<DayPage | null>(null)
  const [ids, choose] = useState<number[]>([])
  const [notice, say] = useState('')
  const [postId, created] = useState(0)
  const [busy, wait] = useState(false)
  const request = useRef<AbortController | null>(null)
  const session = useRef<string | null | undefined>(null)
  function clear() {
    request.current?.abort()
    request.current = null
    session.current = null
    wait(false)
    show(null)
    setPage(0)
    choose([])
    say('')
    created(0)
  }
  useEffect(() => {
    const events = ['nimue:portal', 'storage', 'pagehide']
    events.forEach((e) => window.addEventListener(e, clear))
    document.addEventListener('visibilitychange', clear)
    return () => {
      request.current?.abort()
      events.forEach((e) => window.removeEventListener(e, clear))
      document.removeEventListener('visibilitychange', clear)
    }
  }, [])
  async function run(next: number, save = false) {
    if (request.current || !date) return
    const jwt = token?.()
    if (
      (token && (!jwt || !/^https:\/\/([a-z0-9-]+\.)?spacesangels\.com$/.test(origin))) ||
      (data && jwt !== session.current)
    ) {
      clear()
      say('Reopen this day after signing in.')
      return
    }
    const abort = new AbortController()
    request.current = abort
    session.current = jwt
    wait(true)
    say('')
    try {
      const res = await fetch(origin + '/api/nimue/photo-day', {
        method: 'POST',
        cache: 'no-store',
        credentials: token ? 'omit' : 'same-origin',
        redirect: 'error',
        signal: abort.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(jwt ? { Authorization: 'JWT ' + jwt } : {}),
        },
        body: JSON.stringify({
          space: Number(space),
          channel,
          date,
          zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          page: next,
          ...(save ? { action: 'draft', ids } : { action: 'view' }),
        }),
      })
      if (!res.ok) throw Error()
      const result = await res.json()
      if (abort.signal.aborted || document.hidden || jwt !== token?.()) return
      if (save) {
        if (!Number.isSafeInteger(result?.draft) || result.draft < 1) throw Error()
        created(result.draft)
        show(null)
        choose([])
      } else {
        show(decodeDay(result))
        setPage(next)
      }
    } catch {
      if (!abort.signal.aborted) {
        show(null)
        choose([])
        setPage(0)
        say(
          save
            ? 'Draft unconfirmed. Check Posts before trying again.'
            : 'Could not open this day. Check your portal and My Nimue sync.',
        )
      }
    } finally {
      if (!abort.signal.aborted) {
        wait(false)
        request.current = null
      }
    }
  }
  const row = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' as const }
  return (
    <section
      aria-label="My Nimue photo day"
      style={{
        maxHeight: '50vh',
        overflowY: 'auto',
        flexShrink: 0,
        padding: 12,
        fontSize: 14,
        lineHeight: 1.45,
        background: '#0b202c',
        color: '#edf9f8',
        borderTop: '1px solid #49736d',
      }}
    >
      <div style={row}>
        {!postId && (
          <>
            <input
              aria-label="Photo date"
              type="date"
              value={date}
              style={{ ...control, colorScheme: 'dark' }}
              disabled={busy}
              onChange={(e) => {
                clear()
                setDate(e.target.value)
              }}
            />
            {!data && (
              <button type="button" disabled={busy || !date} style={control} onClick={() => run(0)}>
                Show my photos
              </button>
            )}
          </>
        )}
        {(data || notice || postId > 0 || busy) && (
          <button
            type="button"
            disabled={busy}
            style={{ ...control, marginLeft: 'auto' }}
            onClick={clear}
          >
            Close
          </button>
        )}
      </div>
      <div role="status">
        {busy ? 'Working…' : notice}
        {postId > 0 && (
          <>
            Draft saved.{' '}
            <a
              style={{ color: '#94edda' }}
              href={origin + '/admin/collections/posts/' + postId}
              target="_blank"
              rel="noopener noreferrer"
            >
              Review draft #{postId} ↗
            </a>
          </>
        )}
      </div>
      {data && (
        <>
          <p style={{ margin: '8px 0' }}>
            {data.total
              ? data.total + ' synced · local time · ' + ids.length + ' selected'
              : 'No eligible photos for this date. Try another day.'}
          </p>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit,minmax(min(112px,100%),1fr))',
              gap: 8,
            }}
          >
            {data.items.map((m) => {
              const on = ids.includes(m.id)
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={on}
                  aria-label={'Photo ' + m.id + ' at ' + m.time}
                  disabled={busy || !data.canDraft || !m.image || (!on && ids.length >= 20)}
                  style={{
                    ...control,
                    padding: 4,
                    border: on ? '2px solid #8de6c1' : '2px solid transparent',
                    background: on ? '#235e59' : '#162f3e',
                  }}
                  onClick={() => choose(on ? ids.filter((id) => id !== m.id) : [...ids, m.id])}
                >
                  {m.image ? (
                    <img
                      alt=""
                      src={m.image}
                      style={{
                        display: 'block',
                        width: '100%',
                        maxHeight: 142,
                        aspectRatio: '4/3',
                        objectFit: 'cover',
                        borderRadius: 6,
                      }}
                    />
                  ) : (
                    'Preview unavailable'
                  )}
                  {on ? '✓ ' : ''}
                  {m.time}
                  {m.clock === 'synced' ? ' · synced' : m.clock === 'added' ? ' · added' : ''}
                </button>
              )
            })}
          </div>
          <div style={{ ...row, marginTop: 8 }}>
            {page > 0 && (
              <button type="button" disabled={busy} style={control} onClick={() => run(page - 1)}>
                Earlier
              </button>
            )}
            {(page + 1) * 8 < data.total && (
              <button type="button" disabled={busy} style={control} onClick={() => run(page + 1)}>
                Later
              </button>
            )}
            {ids.length > 0 && (
              <button type="button" disabled={busy} style={control} onClick={() => run(page, true)}>
                Create draft with {ids.length} {ids.length === 1 ? 'photo' : 'photos'}
              </button>
            )}
          </div>
          {data.total > 0 && (
            <small>
              {data.canDraft
                ? 'Select up to 20. The draft uses full photos in time order. Nothing is published.'
                : 'View only · drafting requires creator access.'}
            </small>
          )}
        </>
      )}
    </section>
  )
}
