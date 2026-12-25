'use client'
import { useState } from 'react'
import { fits } from './roomRequest'

const initial = {
  room: 'Harbor Hall',
  provider: 'Avery',
  capacity: '40',
  guests: '12',
  start: '10:00',
  duration: '60',
  buffer: '15',
  opens: '09:00',
  closes: '17:00',
}
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
const clock = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
type Appointment = {
  week?: number
  start: number
  end: number
  from: number
  until: number
  guests: string
}
export function BookingDemo({
  origin = '',
  token,
}: {
  origin?: string
  token?: () => string | null | undefined
}) {
  const [revision, remember] = useState<string | null>(null)
  const [busy, wait] = useState(false)
  const [report, tell] = useState('')
  const [remove, ask] = useState(false)

  const [fields, set] = useState(initial)
  const [bookings, save] = useState<Appointment[]>([])
  const [week, pickWeek] = useState(1)
  const [repeat, times] = useState(1)
  const [customer, view] = useState(false)
  const [requests, queue] = useState<(Appointment & { id: number })[]>([])
  const [next, advance] = useState(1)
  const [decision, decide] = useState<number>()
  const [moving, move] = useState<number>()
  const [preview, review] = useState(false)
  const [notice, say] = useState('')
  const { room, provider, capacity, guests, start, duration, buffer, opens, closes } = fields
  const at = minutes(start),
    end = at + Number(duration),
    from = at - Number(buffer),
    until = end + Number(buffer)
  const others = bookings.filter((_, i) => i !== moving)
  const weeks = Array.from({ length: repeat }, (_, i) => week + i)
  const occupied = others.filter((b) => weeks.includes(b.week ?? 1))
  const clash = occupied.find((b) => from < b.until && until > b.from)
  const problem =
    others.length + repeat > 96
      ? 'Maximum 96 practice visits.'
      : week + repeat > 13
        ? 'Choose weeks within the 12-week rehearsal.'
        : !room.trim() ||
            !provider.trim() ||
            !opens ||
            !closes ||
            !start ||
            minutes(opens) >= minutes(closes)
          ? 'Enter a room, provider and valid hours.'
          : !/^[1-9]\d{0,3}$/.test(capacity) || !fits(Number(capacity), guests)
            ? 'Check the room capacity and guest count.'
            : !/^[1-9]\d{0,2}$/.test(duration) || !/^\d{1,3}$/.test(buffer)
              ? 'Check duration and setup minutes.'
              : from < minutes(opens) || until > minutes(closes)
                ? 'Allow time for setup and cleanup within facility hours.'
                : occupied.some((b) => at < b.end && end > b.start)
                  ? 'Provider already booked.'
                  : occupied.some((b) => from < b.until && until > b.from)
                    ? 'Room busy during setup or cleanup.'
                    : ''
  const canRequest =
    customer &&
    moving === undefined &&
    repeat === 1 &&
    requests.length < 24 &&
    (!problem ||
      problem === 'Provider already booked.' ||
      problem === 'Room busy during setup or cleanup.')
  function blocked(x: Appointment) {
    return bookings.some(
      (b) => (b.week ?? 1) === (x.week ?? 1) && x.from < b.until && x.until > b.from,
    )
  }
  function dismiss(id: number) {
    queue(requests.filter((x) => x.id !== id))
    decide(undefined)
    review(false)
    say('Practice request closed.')
  }
  async function transfer(action: 'load' | 'save' | 'remove') {
    if (busy) return
    const jwt = token?.()
    if (
      token
        ? !jwt || !/^https:\/\/(?:[a-z0-9-]+\.)?spacesangels\.com$/i.test(origin)
        : origin !== ''
    ) {
      tell('Return to your signed-in portal.')
      return
    }
    wait(true)
    ask(false)
    tell('')
    try {
      const body =
        action === 'load'
          ? { action }
          : action === 'save'
            ? { action, revision, snapshot: { fields, bookings, requests } }
            : { action, revision }
      const response = await fetch(origin + '/api/practice-day', {
        method: 'POST',
        redirect: 'error',
        cache: 'no-store',
        credentials: token ? 'omit' : 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(jwt ? { Authorization: 'JWT ' + jwt } : {}),
        },
        body: JSON.stringify(body),
      })
      if (!response.ok) {
        tell(
          response.status === 409
            ? 'A different version is saved. Resume it before replacing it.'
            : response.status === 400
              ? 'Check your fields, hours and bookings. Use up to 96 appointments and names under 81 characters.'
              : 'Check your portal access and try again.',
        )
        return
      }
      const result = await response.json()
      if (token?.() !== jwt) return
      remember(result.revision)
      if (action === 'load') {
        if (!result.snapshot) {
          tell('No saved practice day here.')
          return
        }
        pickWeek(1)
        times(1)
        view(false)
        queue(result.snapshot.requests ?? [])
        advance((result.snapshot.requests?.at(-1)?.id ?? 0) + 1)
        decide(undefined)
        set(result.snapshot.fields)
        save(result.snapshot.bookings)
        move(undefined)
        review(false)
        say('')
      }
      tell(
        action === 'save'
          ? 'Practice day saved privately.'
          : action === 'load'
            ? 'Saved day resumed.'
            : 'Saved practice day removed. Local entries remain.',
      )
    } catch {
      tell('Connection interrupted. Resume to check the saved version.')
    } finally {
      wait(false)
    }
  }
  function field(key: keyof typeof initial, label: string, type = 'number') {
    return (
      <label>
        {label}
        <input
          type={type}
          value={fields[key]}
          onChange={(e) => {
            set({ ...fields, [key]: e.target.value })
            review(false)
            say('')
          }}
        />
      </label>
    )
  }
  return (
    <section aria-label="Booking rehearsal">
      <h3>Demo facility · 12 practice weeks</h3>
      <p>
        No calendar updates, messages or charges. Leaving clears local changes. Use fictional names.
        Save only if you want a private copy on this portal.
      </p>
      <fieldset disabled={busy}>
        <details>
          <summary>Private practice day · Save or resume</summary>
          <p>
            Saving includes pending requests and the waitlist. Resume replaces local edits. Reset
            affects the local day only. Finish a move or preview before saving.
          </p>
          <button
            type="button"
            disabled={moving !== undefined || preview || decision !== undefined}
            onClick={() => void transfer('save')}
          >
            Save practice day
          </button>
          <button type="button" onClick={() => void transfer('load')}>
            Resume saved day
          </button>
          {revision && (
            <button type="button" onClick={() => (remove ? void transfer('remove') : ask(true))}>
              {remove ? 'Confirm removal of saved day' : 'Remove saved day'}
            </button>
          )}
          {remove && (
            <button type="button" onClick={() => ask(false)}>
              Keep saved day
            </button>
          )}
          <div aria-live="polite">{busy ? 'Working…' : report}</div>
        </details>
        <button
          type="button"
          aria-pressed={customer}
          onClick={() => {
            decide(undefined)
            view(!customer)
            review(false)
            say('')
            move(undefined)
            times(1)
          }}
        >
          {customer ? 'Return to organizer' : 'Try as customer'}
        </button>
        {customer ? (
          <p>
            Practice visit with {provider} at {room} · {opens}–{closes}. Choose your time and review
            each week. No payment or notification.
          </p>
        ) : (
          <fieldset disabled={bookings.length > 0 || requests.length > 0}>
            <legend>Facility and provider hours</legend>
            <div className="facility-fields">
              {field('room', 'Room name', 'text')}
              {field('capacity', 'Seats')}
              {field('provider', 'Provider name', 'text')}
              {field('opens', 'Opens', 'time')}
              {field('closes', 'Closes', 'time')}
            </div>
          </fieldset>
        )}
        <div className="facility-fields">
          <label>
            First week
            <select
              value={week}
              onChange={(e) => {
                pickWeek(Number(e.target.value))
                review(false)
                say('')
              }}
            >
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={i + 1}>
                  Week {i + 1}
                </option>
              ))}
            </select>
          </label>
          <label>
            Weekly visits
            <select
              value={repeat}
              disabled={moving !== undefined}
              onChange={(e) => {
                times(Number(e.target.value))
                review(false)
                say('')
              }}
            >
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
        </div>
        <h4>{moving === undefined ? 'New appointment' : 'Move appointment'}</h4>
        <div className="facility-fields">
          {field('start', 'Starts', 'time')}
          {field('guests', 'Guests')}
          {!customer && field('duration', 'Duration (min)')}
          {!customer && field('buffer', 'Setup and cleanup (min each)')}
        </div>
        <div role="status">
          {notice} {clash && 'Week ' + (clash.week ?? 1) + ' · '}
          {preview && 'Weeks ' + weeks.join(', ') + ' · '}
          {problem ||
            (preview
              ? provider +
                ' · ' +
                start +
                '–' +
                clock(end) +
                ' · ' +
                room +
                ' held ' +
                clock(from) +
                '–' +
                clock(until) +
                ' for ' +
                guests +
                ' guests'
              : 'Available for rehearsal')}
        </div>
        <button
          type="button"
          disabled={!!problem}
          className="confirm-room"
          onClick={() => {
            if (problem) return
            if (!preview) {
              review(true)
              say('')
              return
            }
            save(
              [
                ...others,
                ...weeks.map((week) => ({ week, start: at, end, from, until, guests })),
              ].sort((a, b) => (a.week ?? 1) - (b.week ?? 1) || a.start - b.start),
            )
            say(
              customer
                ? 'Practice confirmation · ' + room + ' · ' + start + ' · weeks ' + weeks.join(', ')
                : moving === undefined
                  ? 'Demo appointment saved.'
                  : 'Demo appointment moved.',
            )
            times(1)
            move(undefined)
            review(false)
          }}
        >
          {customer
            ? preview
              ? 'Confirm practice visit'
              : 'Review practice visits'
            : preview
              ? 'Confirm demo appointment'
              : 'Check demo availability'}
        </button>
        <button
          type="button"
          onClick={() => {
            queue([])
            decide(undefined)
            save([])
            move(undefined)
            review(false)
            pickWeek(1)
            times(1)
            view(false)
            set(initial)
            say('Demo reset.')
          }}
        >
          Reset demo
        </button>
        <section aria-label="Provider practice queue">
          <h4>Provider requests · {requests.length} / 24</h4>
          <p>
            Single visits only. Save practice day before leaving to keep requests in queue order.
            Resume saved day to continue. Accepted visits join your practice schedule. No real
            notifications.
          </p>
          {customer && (
            <button
              type="button"
              disabled={!canRequest}
              onClick={() => {
                if (!canRequest) return
                queue([...requests, { id: next, week, start: at, end, from, until, guests }])
                advance(next + 1)
                review(false)
                say('Practice request received. Return to organizer to review.')
              }}
            >
              {clash ? 'Join practice waitlist' : 'Request provider approval'}
            </button>
          )}
          {requests.map((x, i) => {
            const waiting =
              blocked(x) ||
              requests
                .slice(0, i)
                .some(
                  (other) =>
                    !blocked(other) &&
                    other.week === x.week &&
                    other.from < x.until &&
                    other.until > x.from,
                )
            return (
              <div key={x.id} style={{ borderTop: '1px solid #7799aa66', padding: '8px 0' }}>
                <p>
                  Request #{x.id} · Week {x.week} · {clock(x.start)}–{clock(x.end)} · {x.guests}{' '}
                  guests · {waiting ? 'Waitlisted' : 'Ready for provider'}
                </p>
                {!customer &&
                  !waiting &&
                  bookings.length < 96 &&
                  (decision === x.id ? (
                    <>
                      <p>
                        Hold {room} from {clock(x.from)} to {clock(x.until)} for {provider}?
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          if (blocked(x) || bookings.length >= 96) return
                          save(
                            [
                              ...bookings,
                              {
                                week: x.week,
                                start: x.start,
                                end: x.end,
                                from: x.from,
                                until: x.until,
                                guests: x.guests,
                              },
                            ].sort((a, b) => (a.week ?? 1) - (b.week ?? 1) || a.start - b.start),
                          )
                          dismiss(x.id)
                          move(undefined)
                          say('Provider accepted practice request #' + x.id)
                        }}
                      >
                        Confirm practice acceptance
                      </button>
                      <button type="button" onClick={() => decide(undefined)}>
                        Back
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => decide(x.id)}>
                      Review practice request
                    </button>
                  ))}
                <button type="button" onClick={() => dismiss(x.id)}>
                  {customer ? 'Withdraw practice request' : 'Decline practice request'}
                </button>
              </div>
            )
          })}
        </section>
        {bookings.map((b, i) => (
          <article key={(b.week ?? 1) + '-' + b.start}>
            Week {b.week ?? 1} ·{provider} · {clock(b.start)}–{clock(b.end)} · {room} · {b.guests}{' '}
            guests · room held {clock(b.from)}–{clock(b.until)}
            <div>
              <button
                type="button"
                onClick={() => {
                  set({
                    ...fields,
                    start: clock(b.start),
                    guests: b.guests,
                    duration: String(b.end - b.start),
                    buffer: String(b.start - b.from),
                  })
                  pickWeek(b.week ?? 1)
                  times(1)
                  move(i)
                  review(false)
                  say('')
                }}
              >
                {customer ? 'Reschedule practice visit' : 'Move demo booking'}
              </button>
              <button
                type="button"
                onClick={() => {
                  save(bookings.filter((x) => x !== b))
                  move(undefined)
                  review(false)
                  say('Room and provider released.')
                }}
              >
                {customer ? 'Cancel practice visit' : 'Release demo booking'}
              </button>
            </div>
          </article>
        ))}
      </fieldset>
    </section>
  )
}
