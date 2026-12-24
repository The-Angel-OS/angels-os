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
type Appointment = { start: number; end: number; from: number; until: number; guests: string }
export function BookingDemo() {
  const [fields, set] = useState(initial)
  const [bookings, save] = useState<Appointment[]>([])
  const [moving, move] = useState<number>()
  const [preview, review] = useState(false)
  const [notice, say] = useState('')
  const { room, provider, capacity, guests, start, duration, buffer, opens, closes } = fields
  const at = minutes(start),
    end = at + Number(duration),
    from = at - Number(buffer),
    until = end + Number(buffer)
  const others = bookings.filter((_, i) => i !== moving)
  const problem =
    !room.trim() ||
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
            : others.some((b) => at < b.end && end > b.start)
              ? 'Provider already booked.'
              : others.some((b) => from < b.until && until > b.from)
                ? 'Room busy during setup or cleanup.'
                : ''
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
      <h3>Demo facility · one practice day</h3>
      <p>
        Local only. No calendar updates, messages or charges. Leaving the demo clears your practice
        day.
      </p>
      <fieldset disabled={bookings.length > 0}>
        <legend>Facility and provider hours</legend>
        <div className="facility-fields">
          {field('room', 'Room name', 'text')}
          {field('capacity', 'Seats')}
          {field('provider', 'Provider name', 'text')}
          {field('opens', 'Opens', 'time')}
          {field('closes', 'Closes', 'time')}
        </div>
      </fieldset>
      <h4>{moving === undefined ? 'New appointment' : 'Move appointment'}</h4>
      <div className="facility-fields">
        {field('start', 'Starts', 'time')}
        {field('guests', 'Guests')}
        {field('duration', 'Duration (min)')}
        {field('buffer', 'Setup and cleanup (min each)')}
      </div>
      <div role="status">
        {notice}{' '}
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
            [...others, { start: at, end, from, until, guests }].sort((a, b) => a.start - b.start),
          )
          say(moving === undefined ? 'Demo appointment saved.' : 'Demo appointment moved.')
          move(undefined)
          review(false)
        }}
      >
        {preview ? 'Confirm demo appointment' : 'Check demo availability'}
      </button>
      <button
        type="button"
        onClick={() => {
          save([])
          move(undefined)
          review(false)
          set(initial)
          say('Demo reset.')
        }}
      >
        Reset demo
      </button>
      {bookings.map((b, i) => (
        <article key={b.start}>
          {provider} · {clock(b.start)}–{clock(b.end)} · {room} · {b.guests} guests · room held{' '}
          {clock(b.from)}–{clock(b.until)}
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
                move(i)
                review(false)
                say('')
              }}
            >
              Move demo booking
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
              Release demo booking
            </button>
          </div>
        </article>
      ))}
    </section>
  )
}
