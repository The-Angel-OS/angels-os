export type RoomRequest = { people: string; start: string; minutes: string }
// Only prefill an explicit local time. Reject DST gaps and repeated minutes.
export function roomRequest(input: string, now = new Date()): RoomRequest | undefined {
  const m =
    /^(?:help me )?plan (?:a )?(?:room|space) for ([1-9]\d{0,3}) (?:people|guests) (today|tomorrow|\d{4}-\d\d-\d\d) at (1[0-2]|0?[1-9])(?::([0-5]\d))? ?(am|pm)(?: for ([1-9]\d{0,3}) (minutes?|hours?))?[.!?]?$/.exec(
      input.trim().toLowerCase(),
    )
  if (!m) return
  const [, people, day, h, min, period, amount, unit] = m
  const minutes = Number(amount || 60) * (unit?.startsWith('hour') ? 60 : 1)
  if (minutes > 1440) return
  const target = new Date(now)
  if (day === 'tomorrow') target.setDate(target.getDate() + 1)
  const pad = (n: number) => String(n).padStart(2, '0')
  const local = (d: Date) =>
    [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-') +
    'T' +
    pad(d.getHours()) +
    ':' +
    pad(d.getMinutes())
  const start =
    (day.includes('-') ? day : local(target).slice(0, 10)) +
    'T' +
    pad((Number(h) % 12) + (period === 'pm' ? 12 : 0)) +
    ':' +
    (min || '00')
  const date = new Date(start)
  if (
    !Number.isFinite(+date) ||
    date <= now ||
    +date - +now > 365 * 86400000 ||
    local(date) !== start
  )
    return
  const offset = new Date(+date + 86400000).getTimezoneOffset() - date.getTimezoneOffset()
  if (offset > 0 && local(new Date(+date + offset * 60000)) === start) return
  return { people, start, minutes: String(minutes) }
}
export function fits(capacity: number, people: string) {
  return /^[1-9]\d*$/.test(people) && capacity >= Number(people)
}
