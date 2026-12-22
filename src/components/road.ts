import type { Entry } from './journeyMath'
export const miles = (tenths: number) => (tenths / 10).toFixed(1)
export const vehicles = { none: 'Unassigned', van: 'Soul Van', escape: 'Escape' } as const
export type Vehicle = keyof typeof vehicles
export const vehicleOf = (key: string): Vehicle =>
  key.endsWith('-van') ? 'van' : key.endsWith('-escape') ? 'escape' : 'none'
export const suffix = (v: Vehicle) => (v === 'none' ? '' : '-' + v)
export const journeyKey = /^(?:t-\d{1,8}-\d{1,8}|g-[a-f0-9]{32})(?:-van|-escape)?$/
export const distance = (r: Entry) => Number(r.end) - Number(r.start)
export type Fix = { latitude: number; longitude: number; accuracy: number; time: number }
export function advance(prev: Fix | null, next: Fix) {
  const { latitude: x, longitude: y, accuracy: a, time } = next
  if (
    ![x, y, a, time].every(Number.isFinite) ||
    Math.abs(x) > 90 ||
    Math.abs(y) > 180 ||
    a < 0 ||
    a > 35
  )
    return null
  if (!prev) return { last: next, meters: 0 }
  const seconds = (time - prev.time) / 1000
  if (seconds <= 0) return null
  if (seconds > 60) return { last: next, meters: 0 }
  const rad = Math.PI / 180
  const h =
    Math.sin(((x - prev.latitude) * rad) / 2) ** 2 +
    Math.cos(x * rad) *
      Math.cos(prev.latitude * rad) *
      Math.sin(((y - prev.longitude) * rad) / 2) ** 2
  const meters = 12742000 * Math.asin(Math.sqrt(Math.min(1, h)))
  if (meters < Math.max(10, a + prev.accuracy) || meters > seconds * 65) return null
  return { last: next, meters }
}
export function mileageCSV(rows: (Entry & { day: string })[]) {
  const quote = (s: string) =>
    '"' + (/^[\s\uFEFF]*[=+@-]/.test(s) ? "'" : '') + s.replace(/"/g, '""') + '"'
  return (
    [
      'Date,Vehicle,Journey,Source,Start mi,End mi,Miles',
      ...rows
        .filter((r) => !r.video)
        .map((r) => {
          const gps = r.key.startsWith('g-')
          return [
            r.day,
            vehicles[vehicleOf(r.key)],
            quote(r.label),
            gps ? 'GPS estimate' : 'Odometer',
            gps ? '' : miles(Number(r.start)),
            gps ? '' : miles(Number(r.end)),
            miles(distance(r)),
          ].join(',')
        }),
    ].join('\r\n') + '\r\n'
  )
}
export function outline(rows: Entry[]) {
  const journeys = rows.filter((r) => !r.video).reverse()
  const videos = rows.filter((r) => r.video)
  const stops = journeys
    .map((r) => r.label)
    .filter((s) => s.length <= 80)
    .slice(0, 12)
  return { stops, video: videos.length === 1 ? 'https://youtu.be/' + videos[0].video : '' }
}
