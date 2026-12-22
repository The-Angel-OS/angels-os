import {
  isSlot,
  type Report,
  type Review,
  type Vehicle,
  journeyKey,
  vehicleOf,
  suffix,
} from './road'
export { miles } from './road'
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
  profiles?: Partial<Record<Vehicle, string>>
  report?: Report[]
  review?: Review[]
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
  const v = b.vehicle === undefined ? 'none' : b.vehicle
  if (!isSlot(v)) return null
  if (b.action === 'gps') {
    const { tenths, id } = b
    if (
      typeof tenths !== 'number' ||
      !Number.isInteger(tenths) ||
      tenths < 1 ||
      tenths > 30000 ||
      typeof id !== 'string' ||
      !/^[a-f0-9]{32}$/.test(id)
    )
      return null
    return { key: 'g-' + id + suffix(v), label, start: 0, end: tenths, video: null }
  }
  const start = odometer(b.start),
    end = odometer(b.end)
  if (b.action !== 'trip' || start === null || end === null || end <= start || end - start > 30000)
    return null
  return { key: 't-' + start + '-' + end + suffix(v), label, start, end, video: null }
}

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
      !journeyKey.test(r.key) ||
      r.end - r.start > 30000 ||
      (r.key.startsWith('g-')
        ? r.start !== 0
        : r.key !== 't-' + r.start + '-' + r.end + suffix(vehicleOf(r.key)))
    )
      throw Error()
  }
  return b
}
