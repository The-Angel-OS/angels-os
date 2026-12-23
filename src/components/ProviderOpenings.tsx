'use client'
import { useState, useRef, useEffect } from 'react'
import { localStamp } from './RoomWeek'

type Opening = { time: string; seatsLeft: number }
const today = () => localStamp(new Date().toISOString()).slice(0, 10)
export function ProviderOpenings({
  origin = '',
  minutes = '60',
  compare,
}: {
  origin?: string
  minutes?: string
  compare?: (local: string, minutes: string, seats: number) => void
}) {
  const [day, date] = useState(today)
  const [duration, setDuration] = useState(minutes)
  const [slots, set] = useState<Opening[]>()
  const [error, say] = useState('')
  const [busy, wait] = useState(false)
  const ref = useRef<AbortController | null>(null)
  function clear() {
    ref.current?.abort()
    ref.current = null
    set(undefined)
    say('')
    wait(false)
  }
  useEffect(() => {
    window.addEventListener('nimue:portal', clear)
    window.addEventListener('pagehide', clear)
    return () => {
      ref.current?.abort()
      window.removeEventListener('nimue:portal', clear)
      window.removeEventListener('pagehide', clear)
    }
  }, [])
  const valid =
    day >= today() &&
    /^[1-9]\d{0,3}$/.test(duration) &&
    Number(duration) >= 15 &&
    Number(duration) <= 1440
  async function search() {
    if (!valid || (origin && !/^https:\/\/([a-z0-9-]+\.)?spacesangels\.com$/.test(origin))) return
    clear()
    const controller = new AbortController()
    ref.current = controller
    wait(true)
    try {
      const res = await fetch(origin + '/api/booking-ops/public-slots', {
        method: 'POST',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ date: day, duration: Number(duration) }),
      })
      const data = await res.json()
      if (
        !res.ok ||
        data.date !== day ||
        !Array.isArray(data.slots) ||
        !data.slots.every(
          (s: Opening) =>
            /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) &&
            Number.isInteger(s.seatsLeft) &&
            s.seatsLeft > 0,
        )
      )
        throw Error()
      if (!controller.signal.aborted) set(data.slots)
    } catch {
      if (!controller.signal.aborted) say('Could not load provider hours. Try again.')
    } finally {
      if (ref.current === controller) {
        ref.current = null
        wait(false)
      }
    }
  }
  return (
    <section aria-label="Provider openings" style={{ padding: '12px 0' }}>
      <strong>Provider openings</strong>
      <p>
        Check the portal’s service calendar. Times follow the booking page. This check reserves
        neither a provider nor a room.
      </p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
        <label>
          Service date
          <br />
          <input
            style={{ minHeight: 44 }}
            type="date"
            min={today()}
            value={day}
            onChange={(e) => {
              clear()
              date(e.target.value)
            }}
          />
        </label>
        <label>
          Service minutes
          <br />
          <input
            style={{ minHeight: 44, width: 96 }}
            type="number"
            min={15}
            max={1440}
            value={duration}
            onChange={(e) => {
              clear()
              setDuration(e.target.value)
            }}
          />
        </label>
        <button
          type="button"
          style={{
            minHeight: 44,
            padding: '0 12px',
            background: '#97e6cf',
            color: '#102834',
            borderRadius: 8,
          }}
          disabled={!valid || busy}
          onClick={() => void search()}
        >
          Find provider times
        </button>
      </div>
      <div role="status">
        {!valid
          ? 'Choose today or later and 15 to 1440 whole minutes.'
          : busy
            ? 'Checking provider…'
            : error ||
              (slots?.length === 0
                ? 'No openings returned. Try a different date or duration.'
                : slots
                  ? slots.length + ' start times'
                  : '')}
      </div>
      {slots && (
        <ul style={{ display: 'flex', gap: 8, flexWrap: 'wrap', listStyle: 'none', padding: 0 }}>
          {slots.map((s) => (
            <li key={s.time} style={{ border: '1px solid #7798aa', padding: 8, borderRadius: 8 }}>
              <span>
                {s.time} · {s.seatsLeft} left
              </span>
              {compare && (
                <button
                  type="button"
                  style={{ marginLeft: 8 }}
                  aria-label={'Compare rooms at ' + s.time}
                  onClick={() => compare(day + 'T' + s.time, duration, s.seatsLeft)}
                >
                  Compare rooms
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
