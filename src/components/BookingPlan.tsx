'use client'

import { ProviderOpenings } from './ProviderOpenings'
import type { RoomRequest } from './roomRequest'
import { RoomDesk } from './RoomDesk'
import { useState } from 'react'

const kinds = ['Service', 'Space', 'Event'] as const
type Kind = (typeof kinds)[number]

export function planningIntent(text: string): Kind | undefined {
  const match =
    /^(?:plan|help me plan) (?:a |an )?(service|appointment|room|space|event|booking)(?: booking)?[.!?]?$/i.exec(
      text.trim(),
    )
  if (!match) return
  const name = match[1].toLowerCase()
  if (name === 'event') return 'Event'
  return name === 'space' || name === 'room' ? 'Space' : 'Service'
}

export function BookingPlan({
  initial,
  context,
  request,
}: {
  initial: Kind
  request?: RoomRequest
  context?: {
    origin: string
    space: string
    channel: string
    token?: () => string | null | undefined
  }
}) {
  const [kind, select] = useState(initial)
  const [duration, setDuration] = useState(request?.minutes ?? '60')
  const [before, setBefore] = useState('15')
  const [after, setAfter] = useState('15')
  const room = kind !== 'Service'
  const fields = [
    ['Duration', duration, setDuration],
    ['Setup', before, setBefore],
    ['Cleanup', after, setAfter],
  ] as const
  const visible = room ? fields : fields.slice(0, 1)
  const total = Number(duration) + (room ? Number(before) + Number(after) : 0)
  const valid =
    visible.every(([, value]) => /^[0-9]{1,4}$/.test(value)) &&
    Number(duration) > 0 &&
    total <= 1440
  return (
    <section
      aria-label="Booking planner"
      style={{ padding: 12, maxHeight: '45vh', overflowY: 'auto', flexShrink: 0 }}
    >
      <strong>Plan a booking</strong>
      {request && (
        <p>
          Requested for {request.people} people · {new Date(request.start).toLocaleString()} (
          {Intl.DateTimeFormat().resolvedOptions().timeZone}). Review the details before confirming.
        </p>
      )}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '8px 0' }}>
        {kinds.map((k) => (
          <button
            type="button"
            key={k}
            aria-pressed={k === kind}
            onClick={() => select(k)}
            style={{
              minHeight: 44,
              borderRadius: 8,
              padding: '0 12px',
              background: k === kind ? '#97e6cf' : '#183447',
              color: k === kind ? '#102834' : 'white',
            }}
          >
            {k}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {visible.map(([label, value, change]) => (
          <label key={label}>
            {label} (min)
            <br />
            <input
              inputMode="numeric"
              value={value}
              maxLength={4}
              onChange={(e) => change(e.target.value)}
              style={{
                width: 84,
                minHeight: 42,
                borderRadius: 6,
                padding: 6,
                color: 'white',
                background: '#102834',
              }}
            />
          </label>
        ))}
      </div>
      <p role="status">
        {valid
          ? (room ? 'Room time' : 'Provider time') + ': ' + total + ' minutes'
          : 'Enter whole minutes with a positive duration and a total of at most one day.'}
      </p>
      <p>
        {kind === 'Service'
          ? 'Confirm provider hours and any required room separately.'
          : kind === 'Space'
            ? 'Confirm the full time block and occupancy limit with the facility.'
            : 'Confirm the room once. Count guests separately and cap registrations at the approved occupancy.'}
      </p>
      <small>The estimate alone does not reserve anything.</small>
      {valid && context && kind === 'Service' && (
        <ProviderOpenings key={duration} origin={context.origin} minutes={duration} />
      )}
      {valid && context && (
        <RoomDesk
          request={request}
          key={[kind, duration, before, after].join('-')}
          kind={kind}
          duration={duration}
          before={room ? before : '0'}
          after={room ? after : '0'}
          context={context}
        />
      )}
    </section>
  )
}
