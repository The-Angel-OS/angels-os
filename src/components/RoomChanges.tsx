'use client'
import { useState, useEffect, useRef } from 'react'
import { localStamp } from './RoomWeek'
type Change = {
  prior: string[]
  next: string[]
  lo: string[]
  hi: string[]
  proof: string
  expires: number
}
export function RoomChanges({
  id,
  series,
  site,
  owner,
  done,
}: {
  id: number
  series: boolean
  site: number
  owner: number
  done: (count: number) => void
}) {
  const [scope, range] = useState('one')
  const [operation, mode] = useState('move')
  const [dates, edit] = useState<string[]>([])
  const [offer, show] = useState<Change>()
  const [error, say] = useState('')
  const [busy, wait] = useState(false)
  const live = useRef<AbortController | null>(null)
  useEffect(() => () => live.current?.abort(), [])
  function reset() {
    show(undefined)
    edit([])
    say('')
  }
  async function run() {
    if (live.current) return
    const c = (live.current = new AbortController())
    wait(true)
    say('')
    try {
      const starts =
        operation === 'move' && dates.length
          ? dates.map((s) => {
              const d = new Date(s)
              if (!s || !Number.isFinite(+d) || localStamp(d.toISOString()) !== s)
                throw Error('Check each local date and time.')
              const offset = new Date(+d + 86400000).getTimezoneOffset() - d.getTimezoneOffset()
              if (offset > 0 && localStamp(new Date(+d + offset * 60000).toISOString()) === s)
                throw Error('Choose a time outside the repeated hour.')
              return d.toISOString()
            })
          : undefined
      const res = await fetch('/api/facilities', {
        method: 'POST',
        cache: 'no-store',
        redirect: 'error',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        signal: c.signal,
        body: JSON.stringify({
          site,
          owner,
          id,
          scope,
          operation,
          starts,
          action: offer ? 'apply' : 'manage',
          expires: offer?.expires,
          proof: offer?.proof,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw Error(data.error || 'Refresh the calendar.')
      if (c.signal.aborted) return
      if (data.updated) {
        done(data.updated)
        return
      }
      if (data.dates) {
        edit(data.dates.map((r: { starts_at: string }) => localStamp(r.starts_at)))
        return
      }
      show(data)
    } catch (e) {
      if (!c.signal.aborted) {
        say(e instanceof Error ? e.message : 'Refresh and retry.')
        show(undefined)
      }
    } finally {
      live.current = null
      if (!c.signal.aborted) wait(false)
    }
  }
  return (
    <details
      onToggle={(e) => {
        if (!e.currentTarget.open) {
          live.current?.abort()
          reset()
          wait(false)
        }
      }}
    >
      <summary>{series ? 'Manage weekly dates' : 'Reschedule'}</summary>
      <fieldset disabled={busy}>
        {series && (
          <label>
            Dates{' '}
            <select
              value={scope}
              onChange={(e) => {
                reset()
                range(e.target.value)
              }}
            >
              <option value="one">This date</option>
              <option value="following">This and later dates</option>
            </select>
          </label>
        )}
        <label>
          Change{' '}
          <select
            value={operation}
            onChange={(e) => {
              reset()
              mode(e.target.value)
            }}
          >
            <option value="move">Reschedule</option>
            <option value="release">Release</option>
          </select>
        </label>
        {dates.length > 0 && (
          <p>
            Edit local starts in {Intl.DateTimeFormat().resolvedOptions().timeZone}. Duration, setup
            and cleanup stay the same.
          </p>
        )}
        {dates.map((s, i) => (
          <label key={i}>
            Start {i + 1}{' '}
            <input
              type="datetime-local"
              value={s}
              onChange={(e) => {
                show(undefined)
                say('')
                edit(dates.map((v, j) => (j === i ? e.target.value : v)))
              }}
            />
          </label>
        ))}
        {offer && (
          <ol>
            {offer.prior.map((s, i) => (
              <li key={s}>
                {new Date(s).toLocaleString()} →{' '}
                {operation === 'release' ? 'Release' : new Date(offer.next[i]).toLocaleString()}
              </li>
            ))}
          </ol>
        )}
        <button type="button" onClick={() => void run()}>
          {offer
            ? 'Confirm ' +
              (operation === 'release' ? 'release' : 'move') +
              ' · ' +
              offer.prior.length +
              ' dates'
            : operation === 'move' && !dates.length
              ? 'Load dates'
              : 'Preview changes'}
        </button>
        <button type="button" onClick={reset}>
          Discard
        </button>
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </details>
  )
}
