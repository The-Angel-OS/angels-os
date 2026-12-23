'use client'
export type Entry = {
  id: number
  kind: string
  title: string
  start: string
  finish: string
  guests: number | null
}
export type Block = {
  id: number
  kind: string
  title: string
  source_id?: number | null
  room_id: number
  booked_from: string
  booked_until: string
}
export function moveDay(day: string, n: number) {
  const date = new Date(day)
  date.setDate(date.getDate() + n)
  return date.toISOString()
}
export function monday(start?: string) {
  const date = start ? new Date(start) : new Date()
  date.setHours(0, 0, 0, 0)
  return moveDay(date.toISOString(), -((date.getDay() + 6) % 7))
}
export const localStamp = (iso: string) => {
  const d = new Date(iso)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const short = (iso: string) =>
  new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' })
export function Week({
  week,
  go,
  entries,
  blocks,
  link,
  roomName,
  truncated,
}: {
  week: string
  go: (day: string) => void
  entries: Entry[]
  blocks: Block[]
  link: (entry: Entry) => void
  roomName: (id: number) => string | undefined
  truncated: boolean
}) {
  return (
    <section aria-label="Weekly schedule">
      <div
        style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 12 }}
      >
        <strong style={{ marginRight: 'auto' }}>
          {short(week)} – {short(moveDay(week, 6))} · {new Date(week).getFullYear()}
        </strong>
        <button
          type="button"
          aria-label="Previous week"
          disabled={week <= monday()}
          onClick={() => go(moveDay(week, -7))}
        >
          ←
        </button>
        <button type="button" onClick={() => go(monday())}>
          This week
        </button>
        <button
          type="button"
          aria-label="Next week"
          disabled={Date.parse(week) > Date.now() + 360 * 86400000}
          onClick={() => go(moveDay(week, 7))}
        >
          →
        </button>
      </div>
      <p style={{ fontSize: 13 }}>
        Local time · {Intl.DateTimeFormat().resolvedOptions().timeZone}. Select an upcoming event or
        confirmed appointment to attach a room.
      </p>
      {truncated && (
        <p role="alert">
          Busy week. Only the first 500 records per list are shown. Always check the time before
          confirming.
        </p>
      )}
      <div
        tabIndex={0}
        aria-label="Seven day schedule"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(7,minmax(128px,1fr))',
          gap: 6,
          overflowX: 'auto',
          paddingBottom: 10,
          scrollSnapType: 'x proximity',
        }}
      >
        {Array.from({ length: 7 }, (_, i) => {
          const day = moveDay(week, i),
            next = moveDay(week, i + 1)
          const list = entries.filter((e) => e.start >= day && e.start < next)
          const rooms = blocks.filter((b) => b.booked_from < next && b.booked_until > day)
          const today =
            localStamp(day).slice(0, 10) === localStamp(new Date().toISOString()).slice(0, 10)
          return (
            <div
              key={day}
              style={{
                border: today ? '2px solid #279284' : '1px solid #7798aa66',
                borderRadius: 10,
                padding: 7,
                scrollSnapAlign: 'start',
                overflowWrap: 'anywhere',
              }}
            >
              <strong>
                {new Date(day).toLocaleDateString([], { weekday: 'short', day: 'numeric' })}
              </strong>
              {!list.length && !rooms.length && (
                <div style={{ opacity: 0.7, fontSize: 13, marginTop: 10 }}>No entries</div>
              )}
              {list.map((e) => {
                const found = blocks.find((b) => b.source_id === e.id && b.kind === e.kind)
                const reason = found
                  ? roomName(found.room_id)
                  : e.start <= new Date().toISOString()
                    ? 'Started'
                    : !e.guests
                      ? 'Set event capacity'
                      : !e.finish || e.finish <= e.start
                        ? 'Set end time'
                        : ''
                return (
                  <button
                    key={e.kind + e.id}
                    type="button"
                    disabled={!!reason}
                    onClick={() => link(e)}
                    style={{
                      display: 'block',
                      textAlign: 'left',
                      fontSize: 13,
                      width: '100%',
                      borderLeft: '4px solid ' + (e.kind === 'Event' ? '#ffc885' : '#8bc2ff'),
                      opacity: 1,
                    }}
                  >
                    {e.kind === 'Event' ? 'Event' : 'Appointment'}
                    <br />
                    {clock(e.start)}
                    <br />
                    <strong>{e.title}</strong>
                    <br />
                    {reason || 'Link room →'}
                  </button>
                )
              })}
              {rooms.map((b) => (
                <div
                  key={b.id}
                  style={{
                    background: '#d6f5eb',
                    color: '#113b32',
                    padding: 6,
                    borderRadius: 6,
                    fontSize: 13,
                    marginTop: 5,
                  }}
                >
                  <strong>{roomName(b.room_id)}</strong>
                  <br />
                  {clock(b.booked_from < day ? day : b.booked_from)} –{' '}
                  {b.booked_until >= next ? 'midnight' : clock(b.booked_until)}
                  <br />
                  {b.title}
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </section>
  )
}
