'use client'
import { BookingDemo } from './BookingDemo'
import { RoomChanges } from './RoomChanges'
import { ProviderOpenings } from './ProviderOpenings'
import { fits, type RoomRequest } from './roomRequest'
import { Week, monday, localStamp, moveDay, type Entry } from './RoomWeek'
import { useEffect, useRef, useState } from 'react'

type Context = {
  origin?: string
  token?: () => string | null | undefined
  space?: string
  channel?: string
}
type Schedule = {
  site: number
  owner: number
  rooms: { id: number; name: string; capacity: number }[]
  sources: Entry[]
  truncated: boolean
  bookings: {
    source_id: number | null
    series_id?: string | null
    id: number
    title: string
    kind: string
    room_id: number
    guests: number
    booked_from: string
    booked_until: string
  }[]
}
type Offer = {
  series?: { from: string; until: string }[]
  proof: string
  expires: number
  slot: { from: string; until: string }
}
const clock = (iso: string) =>
  new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
export function RoomDesk({
  context,
  request,
  kind = 'Space',
  duration = '60',
  before = '15',
  after = '15',
}: {
  request?: RoomRequest
  context?: Context
  kind?: string
  duration?: string
  before?: string
  after?: string
}) {
  const [weeks, repeat] = useState('1')
  const [comparison, compare] = useState<{ at: string; duration: string; seats: number }>()
  const [week, setWeek] = useState(() => monday(request?.start))
  const [linked, attach] = useState<Entry>()
  const [choices, suggest] = useState<{ id: number; name: string; start: string }[]>([])
  const form = useRef<HTMLDivElement>(null)
  function link(e: Entry) {
    invalidate()
    const length = (Date.parse(e.finish) - Date.parse(e.start)) / 60000
    if (
      !Number.isInteger(length) ||
      length < 1 ||
      length > 1440 ||
      new Date(e.start).getUTCSeconds() !== 0 ||
      new Date(e.start).getUTCMilliseconds() !== 0
    ) {
      say('Linked entries require whole minutes and a duration of at most one day.')
      return
    }
    repeat('1')
    compare(undefined)
    attach(e)
    choose(e.kind)
    name(e.title)
    time(localStamp(e.start))
    minutes(String(length))
    count(String(e.guests || 1))
    form.current?.scrollIntoView?.({ block: 'nearest' })
  }
  const [schedule, set] = useState<Schedule>()
  const [message, say] = useState('')
  const [demo, rehearse] = useState(false)
  const [busy, wait] = useState(false)
  const [proposal, show] = useState<Offer>()
  const [cancel, ask] = useState<number>()
  const [room, pick] = useState('')
  const [start, time] = useState(request?.start ?? '')
  const [title, name] = useState('')
  const [guests, count] = useState(request?.people ?? '1')
  const [newRoom, rename] = useState('')
  const [capacity, limit] = useState('')
  const [purpose, choose] = useState(kind)
  const [length, minutes] = useState(duration)
  const [setup, prepare] = useState(before)
  const [cleanup, finish] = useState(after)
  const ref = useRef<AbortController | null>(null)
  const { origin = '', token, space, channel } = context || {}
  const invalidate = () => {
    suggest([])
    show(undefined)
    say('')
  }
  useEffect(() => {
    const reset = () => {
      rehearse(false)
      ref.current?.abort()
      ref.current = null
      set(undefined)
      suggest([])
      attach(undefined)
      repeat('1')
      compare(undefined)
      setWeek(monday())
      show(undefined)
      ask(undefined)
      wait(false)
      name('')
      pick('')
      time('')
      count('1')
      say('')
    }
    window.addEventListener('nimue:portal', reset)
    window.addEventListener('pagehide', reset)
    return () => {
      ref.current?.abort()
      window.removeEventListener('nimue:portal', reset)
      window.removeEventListener('pagehide', reset)
    }
  }, [origin, space, channel])
  async function send(action: string, id?: number, target = week, matching = false) {
    if (ref.current) return
    if (action === 'load' && !matching) compare(undefined)
    if (matching) set(undefined)
    const jwt = token?.()
    if (
      token ? !jwt || !/^https:\/\/([a-z0-9-]+\.)?spacesangels\.com$/.test(origin) : origin !== ''
    ) {
      say('Open your portal to manage rooms.')
      return
    }
    const controller = new AbortController()
    ref.current = controller
    wait(true)
    suggest([])
    say('')
    ask(undefined)
    try {
      const body: Record<string, unknown> = {
        action,
        week: target,
        space,
        channel,
        site: schedule?.site,
        owner: schedule?.owner,
        id,
      }
      if (action === 'add') Object.assign(body, { name: newRoom, capacity: Number(capacity) })
      if (action === 'preview' || action === 'confirm') {
        const date = new Date(start)
        if (
          !start ||
          !Number.isFinite(date.getTime()) ||
          date.getHours() !== Number(start.slice(11, 13))
        ) {
          say('Choose a valid local start time.')
          return
        }
        Object.assign(body, {
          weeks: purpose === 'Space' && !linked ? Number(weeks) : 1,
          zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          room: Number(room),
          title,
          kind: purpose,
          source: linked?.id,
          start: linked?.start ?? date.toISOString(),
          guests: Number(guests),
          duration: Number(length),
          before: Number(setup),
          after: Number(cleanup),
          proof: proposal?.proof,
          expires: proposal?.expires,
        })
      }
      const res = await fetch(origin + '/api/facilities', {
        method: 'POST',
        redirect: 'error',
        cache: 'no-store',
        credentials: token ? 'omit' : 'same-origin',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(jwt ? { Authorization: 'JWT ' + jwt } : {}),
        },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (controller.signal.aborted || token?.() !== jwt) return
      show(undefined)
      if (!res.ok) {
        if (action === 'preview' && res.status === 409 && Array.isArray(data.choices))
          suggest(data.choices)
        say(data.error || 'Check manager access.')
        return
      }
      if (action === 'preview') {
        show(data)
        return
      }
      if (action === 'confirm') {
        attach(undefined)
        pick('')
        name('')
        time('')
        repeat('1')
        compare(undefined)
        say(
          data.count
            ? data.count + ' weekly room reservations saved. Refresh to review each date.'
            : 'Room reserved · #' + data.reserved + '. Refresh to see the updated schedule.',
        )
        set(undefined)
        return
      }
      if (linked && !matching) {
        name('')
        time('')
        pick('')
      }
      setWeek(target)
      attach(undefined)
      set(data)
      if (action === 'add') {
        rename('')
        limit('')
        say('Room added.')
      }
      if (action === 'cancel') say('Room reservation released.')
    } catch {
      if (!controller.signal.aborted) {
        show(undefined)
        say('Connection interrupted. Refresh the schedule before retrying.')
      }
    } finally {
      if (ref.current === controller) {
        ref.current = null
        wait(false)
      }
    }
  }
  const suitable =
    schedule?.rooms
      .filter((r) => fits(r.capacity, guests))
      .sort((a, b) => a.capacity - b.capacity || a.name.localeCompare(b.name)) ?? []
  const comparing =
    comparison &&
    comparison.at === start &&
    comparison.duration === length &&
    purpose === 'Service' &&
    !linked
  const from = +new Date(start) - Number(setup) * 60000
  const until = +new Date(start) + (Number(length) + Number(cleanup)) * 60000
  const covered =
    !!schedule &&
    !schedule.truncated &&
    from >= Date.parse(week) &&
    until <= Date.parse(week) + 8 * 86400000 &&
    from > Date.now() &&
    !!setup &&
    !!cleanup &&
    Number(setup) >= 0 &&
    Number(cleanup) >= 0 &&
    until - from <= 86400000
  const available =
    comparing && covered
      ? suitable.filter(
          (r) =>
            !schedule?.bookings.some(
              (b) =>
                b.room_id === r.id &&
                Date.parse(b.booked_from) < until &&
                Date.parse(b.booked_until) > from,
            ),
        )
      : []
  const selectedFits = suitable.some((r) => String(r.id) === room)
  const roomName = (id: number) => schedule?.rooms.find((r) => r.id === id)?.name
  return (
    <section className="facility-desk" aria-label="Room calendar">
      <style>
        {
          '.facility-desk{padding:14px;border:1px solid #77889966;border-radius:12px;text-align:left;margin:12px 0;line-height:1.5;overflow-wrap:anywhere}.facility-desk fieldset{min-width:0;border:none;padding:0}.facility-desk summary{padding:10px 0;cursor:pointer}.facility-desk button,.facility-desk input,.facility-desk select{min-height:44px;padding:7px 10px;border:1px solid #7798aa;border-radius:8px;background:#102834;color:#fff;max-width:100%;font:inherit}.facility-desk button{cursor:pointer;margin:4px 4px 4px 0}.facility-desk button:disabled{opacity:.6}.facility-desk label{display:flex;flex-direction:column;min-width:0;gap:3px}.facility-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(145px,100%),1fr));gap:10px;margin:10px 0}.facility-desk article{padding:10px 0;border-top:1px solid #77889955}.facility-desk .confirm-room{background:#94ebce;color:#102834}'
        }
      </style>
      <button
        type="button"
        disabled={busy}
        aria-pressed={demo}
        onClick={() => {
          invalidate()
          rehearse(!demo)
        }}
      >
        {demo ? 'Exit demo' : 'Try demo facility'}
      </button>
      {demo ? (
        <BookingDemo origin={origin} token={token} />
      ) : (
        <>
          {(!context || kind === 'Service') && (
            <fieldset disabled={busy}>
              <ProviderOpenings
                minutes={duration}
                origin={origin}
                compare={(at, d, seats) => {
                  const t = new Date(at)
                  if (
                    !Number.isFinite(+t) ||
                    +t <= Date.now() ||
                    localStamp(t.toISOString()) !== at
                  ) {
                    say('Choose a future time valid on this device.')
                    return
                  }
                  invalidate()
                  attach(undefined)
                  repeat('1')
                  choose('Service')
                  pick('')
                  time(at)
                  minutes(d)
                  compare({ at, duration: d, seats })
                  if (!title || linked) name('Service')
                  void send('load', undefined, monday(at), true)
                }}
              />
            </fieldset>
          )}
          <strong>Shared rooms</strong>
          <p>
            Check room time, appointments and events together. A linked room follows the original
            schedule.
          </p>
          <button type="button" disabled={busy} onClick={() => void send('load')}>
            {schedule ? 'Refresh schedule' : 'Check room availability'}
          </button>
          <div aria-live="polite">{busy ? 'Checking…' : message}</div>
          {schedule && (
            <fieldset disabled={busy}>
              {schedule.sources && (
                <Week
                  week={week}
                  entries={schedule.sources}
                  blocks={schedule.bookings}
                  truncated={schedule.truncated}
                  roomName={roomName}
                  link={link}
                  go={(day) => void send('load', undefined, day)}
                />
              )}
              {!context && (
                <details>
                  <summary>Add a room</summary>
                  <div className="facility-fields">
                    <label>
                      Room name
                      <input
                        maxLength={80}
                        value={newRoom}
                        onChange={(e) => rename(e.target.value)}
                      />
                    </label>
                    <label>
                      Occupancy limit
                      <input
                        type="number"
                        min={1}
                        value={capacity}
                        onChange={(e) => limit(e.target.value)}
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    disabled={!newRoom.trim() || Number(capacity) < 1}
                    onClick={() => void send('add')}
                  >
                    Save room
                  </button>
                </details>
              )}
              {!schedule.rooms.length ? (
                <p>No rooms here yet. A portal manager can add one in Scheduling.</p>
              ) : (
                <>
                  <div ref={form}>
                    {linked && (
                      <p>
                        Linking {linked.kind === 'Event' ? 'event' : 'appointment'} #{linked.id} ·{' '}
                        {linked.title}.{' '}
                        <button
                          type="button"
                          onClick={() => {
                            attach(undefined)
                            invalidate()
                          }}
                        >
                          Unlink draft
                        </button>
                      </p>
                    )}
                  </div>
                  {comparing && comparison && (
                    <article aria-label="Matching rooms">
                      <strong>
                        {comparison.at.replace('T', ' ')} · {comparison.duration} min ·{' '}
                        {comparison.seats} provider seats at last check
                      </strong>
                      <p>
                        Room times use {Intl.DateTimeFormat().resolvedOptions().timeZone}. Verify
                        the provider uses the same local clock. A room confirmation does not book
                        the provider.
                      </p>
                      {!covered
                        ? 'Refresh or check the setup and cleanup window. The full interval is not available for comparison.'
                        : Number(guests) > comparison.seats
                          ? 'The provider has fewer seats than your group.'
                          : available.length === 0
                            ? 'No matching room is open for the whole interval.'
                            : available.map((r) => (
                                <button
                                  type="button"
                                  key={r.id}
                                  aria-pressed={room === String(r.id)}
                                  onClick={() => {
                                    invalidate()
                                    pick(String(r.id))
                                  }}
                                >
                                  {r.name} · {r.capacity} seats
                                </button>
                              ))}
                      <button
                        type="button"
                        onClick={() => {
                          compare(undefined)
                          invalidate()
                        }}
                      >
                        Plan room separately
                      </button>
                    </article>
                  )}
                  {!comparing && (
                    <div role="status">
                      {!fits(100000, guests) ? (
                        'Enter a positive whole number of people.'
                      ) : suitable.length === 0 ? (
                        'No room fits this group.'
                      ) : (
                        <>
                          {room && !selectedFits && 'Selected room is too small. '}
                          {suitable.length} {suitable.length === 1 ? 'room fits' : 'rooms fit'}{' '}
                          {guests}.{' '}
                          <button
                            type="button"
                            disabled={room === String(suitable[0].id)}
                            onClick={() => {
                              invalidate()
                              pick(String(suitable[0].id))
                            }}
                          >
                            Use smallest fit · {suitable[0].name} ({suitable[0].capacity})
                          </button>
                          <small> Capacity only. Check the time for availability.</small>
                        </>
                      )}
                    </div>
                  )}
                  <div className="facility-fields" onChange={invalidate}>
                    <label>
                      Room
                      <select value={room} onChange={(e) => pick(e.target.value)}>
                        <option value="">Select room</option>
                        {schedule.rooms.map((r) => (
                          <option key={r.id} value={r.id} disabled={!fits(r.capacity, guests)}>
                            {r.name} · {r.capacity} max
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Use
                      <select
                        disabled={!!linked}
                        value={purpose}
                        onChange={(e) => {
                          repeat('1')
                          choose(e.target.value)
                        }}
                      >
                        {['Space', 'Service', 'Event'].map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    </label>
                    {purpose === 'Space' && !linked && (
                      <label>
                        Repeat
                        <select value={weeks} onChange={(e) => repeat(e.target.value)}>
                          {Array.from({ length: 12 }, (_, i) => (
                            <option key={i} value={i + 1}>
                              {i === 0 ? 'Once' : 'Weekly · ' + (i + 1) + ' dates'}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <label>
                      Reservation name
                      <input
                        disabled={!!linked}
                        value={title}
                        maxLength={80}
                        onChange={(e) => name(e.target.value)}
                      />
                    </label>
                    <label>
                      Local start
                      <input
                        type="datetime-local"
                        disabled={!!linked}
                        value={start}
                        onChange={(e) => time(e.target.value)}
                      />
                    </label>
                    {(
                      [
                        ['People', guests, count],
                        ['Duration (min)', length, minutes],
                        ['Setup (min)', setup, prepare],
                        ['Cleanup (min)', cleanup, finish],
                      ] as const
                    ).map(([k, v, change]) => (
                      <label key={k}>
                        {k}
                        <input
                          type="number"
                          min={0}
                          disabled={!!linked && k === 'Duration (min)'}
                          value={v}
                          onChange={(e) => change(e.target.value)}
                        />
                      </label>
                    ))}
                  </div>
                  <button
                    type="button"
                    disabled={
                      !!(
                        comparing &&
                        comparison &&
                        (Number(guests) > comparison.seats ||
                          !available.some((r) => String(r.id) === room))
                      ) ||
                      !selectedFits ||
                      !title.trim() ||
                      !start ||
                      !setup ||
                      !cleanup
                    }
                    onClick={() => void send('preview')}
                  >
                    Check this time
                  </button>
                  {choices.length > 0 && (
                    <div aria-label="Other openings">
                      <p>Choose an opening, then check it again before confirming.</p>
                      {choices.map((c) => (
                        <button
                          type="button"
                          key={c.id + c.start}
                          onClick={() => {
                            pick(String(c.id))
                            time(localStamp(c.start))
                            invalidate()
                          }}
                        >
                          {c.name} · {clock(c.start)}
                        </button>
                      ))}
                    </div>
                  )}
                  {proposal && (
                    <article>
                      <strong>
                        {roomName(Number(room))} · {title}
                      </strong>
                      <p>
                        {proposal.series
                          ? 'All ' +
                            proposal.series.length +
                            ' dates checked in ' +
                            Intl.DateTimeFormat().resolvedOptions().timeZone +
                            '. '
                          : null}
                        {clock(proposal.slot.from)} – {clock(proposal.slot.until)} including setup
                        and cleanup. Available now. No hold until confirmed.
                      </p>
                      {proposal.series && (
                        <>
                          <ol>
                            {proposal.series.map((s) => (
                              <li key={s.from}>
                                {clock(s.from)} – {clock(s.until)}
                              </li>
                            ))}
                          </ol>
                          <p>All dates or none. Release individual dates in the dashboard.</p>
                        </>
                      )}
                      <button
                        type="button"
                        className="confirm-room"
                        onClick={() => void send('confirm')}
                      >
                        {proposal.series
                          ? 'Confirm all ' + proposal.series.length + ' dates'
                          : 'Confirm room reservation'}
                      </button>
                      <button type="button" onClick={invalidate}>
                        Discard
                      </button>
                    </article>
                  )}
                  <details>
                    <summary>
                      Room blocks this week ·{' '}
                      {schedule.bookings.filter((b) => b.booked_from < moveDay(week, 7)).length}
                    </summary>
                    {schedule.bookings
                      .filter((b) => b.booked_from < moveDay(week, 7))
                      .map((b) => (
                        <article key={b.id}>
                          <strong>
                            {roomName(b.room_id)} · {b.title}
                          </strong>
                          <div>
                            {b.kind} · {b.guests} people
                          </div>
                          {clock(b.booked_from)} – {clock(b.booked_until)}
                          {!context && !b.source_id && Date.parse(b.booked_from) > Date.now() && (
                            <RoomChanges
                              key={b.id + '-' + b.booked_from}
                              id={b.id}
                              series={!!b.series_id}
                              site={schedule.site}
                              owner={schedule.owner}
                              done={(n) => {
                                invalidate()
                                set(undefined)
                                compare(undefined)
                                say('Updated ' + n + ' room dates. Reload to review the calendar.')
                              }}
                            />
                          )}
                          {!context && Date.parse(b.booked_until) > Date.now() && (
                            <div>
                              {cancel === b.id ? (
                                <>
                                  <button type="button" onClick={() => void send('cancel', b.id)}>
                                    Confirm release
                                  </button>
                                  <button type="button" onClick={() => ask(undefined)}>
                                    Keep
                                  </button>
                                </>
                              ) : (
                                <button type="button" onClick={() => ask(b.id)}>
                                  Release room
                                </button>
                              )}
                            </div>
                          )}
                        </article>
                      ))}
                  </details>
                </>
              )}
            </fieldset>
          )}
        </>
      )}
    </section>
  )
}
