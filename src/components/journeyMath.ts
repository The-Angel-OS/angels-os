export type Entry = {
  key: string
  label: string
  start: number | null
  end: number | null
  video: string | null
}
export type Book = {
  owner: number
  site: number
  day: string
  rows: Entry[]
  today: number
  month: number
}
export function odometer(raw: unknown) {
  if (typeof raw !== 'string' || !/^\d{1,7}(?:[.,]\d)?$/.test(raw.trim())) return null
  const [whole, part = '0'] = raw.trim().replace(',', '.').split('.')
  return Number(whole) * 10 + Number(part)
}
export function entry(input: unknown): Entry | null {
  const b = input as Record<string, unknown>
  if (
    typeof b?.label !== 'string' ||
    !b.label.trim() ||
    b.label.length > 120 ||
    /[\x00-\x1F]/.test(b.label)
  )
    return null
  const label = b.label.trim()
  if (
    b.action === 'link' &&
    b.reviewed === true &&
    typeof b.video === 'string' &&
    /^[\w-]{11}$/.test(b.video)
  )
    return { key: 'v-' + b.video, label, video: b.video, start: null, end: null }
  const start = odometer(b.start),
    end = odometer(b.end)
  if (b.action !== 'trip' || start === null || end === null || end <= start || end - start > 30000)
    return null
  return { key: 't-' + start + '-' + end, label, start, end, video: null }
}
export const miles = (tenths: number) => (tenths / 10).toFixed(1)
export function decodeBook(raw: unknown, day: string): Book {
  const b = raw as Book
  if (
    !b ||
    b.day !== day ||
    ![b.owner, b.site, b.today, b.month].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    !b.owner ||
    !b.site ||
    !Array.isArray(b.rows) ||
    b.rows.length > 100
  )
    throw Error()
  for (const r of b.rows) {
    if (!r || typeof r.key !== 'string' || typeof r.label !== 'string' || r.label.length > 120)
      throw Error()
    if (r.video !== null) {
      if (typeof r.video !== 'string' || !/^[\w-]{11}$/.test(r.video) || r.key !== 'v-' + r.video)
        throw Error()
    } else if (
      r.start === null ||
      r.end === null ||
      !Number.isSafeInteger(r.start) ||
      !Number.isSafeInteger(r.end) ||
      r.end <= r.start ||
      r.start < 0 ||
      r.key !== 't-' + r.start + '-' + r.end
    )
      throw Error()
  }
  return b
}
