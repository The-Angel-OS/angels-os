export type Point = { post: number; video: string; seconds: number }
export type Story = { id: number; slug: string; title: string; sourceUrl?: string | null }
export type Entry = Point & { name: string; collection: string }
type Requester = (url: string, init?: RequestInit) => Promise<Response>
export type Props = { tenant: number; request: Requester }
const clean = (s: unknown, n: number) =>
  typeof s === 'string' && s.trim() === s && s.length > 0 && s.length <= n && !/[\x00-\x1F]/.test(s)
export const valid = (n: number) => Number.isSafeInteger(n) && n > 0
export function moments(data: unknown): Entry[] {
  if (data == null) return []
  if (
    !Array.isArray(data) ||
    data.length > 40 ||
    !data.every(
      (e) =>
        e &&
        valid(e.post) &&
        valid(e.seconds) &&
        e.seconds <= 604800 &&
        typeof e.video === 'string' &&
        /^[\w-]{11}$/.test(e.video) &&
        clean(e.name, 60) &&
        clean(e.collection, 32),
    )
  )
    throw Error('Invalid collection')
  return data
}
export function mission(topic: string) {
  if (!topic) return 'Find two moments worth sharing from different videos.'
  if (topic === 'Nature') return 'Find two signs of the changing seasons.'
  if (topic === 'Dogs') return 'Spot two different ways a dog communicates.'
  if (topic === 'Music') return 'Mark two changes in rhythm or mood.'
  if (topic === 'History') return 'Find two traces of the past in today’s landscape.'
  if (topic === 'Technology') return 'Spot two tools solving the same problem.'
  return 'Find two landmarks that tell a story about ' + topic + '.'
}
export function videoMatches(item: Story, e: Entry) {
  try {
    const u = new URL(item.sourceUrl || '')
    if (
      !/^(?:(?:www|m|music)\.)?youtube(?:-nocookie)?\.com$|^(?:www\.)?youtu\.be$/.test(u.hostname)
    )
      return false
    return (
      item.id === e.post && (u.searchParams.get('v') || u.pathname.split('/').pop()) === e.video
    )
  } catch {
    return false
  }
}
