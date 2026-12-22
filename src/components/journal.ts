export type Video = { id: string; title: string }
export type DaySummary = { activity: number; videos: Video[]; periods: number[] }
export type Story = { title: string; intro: string; stops: string[]; video: string }
export const blankStory = (): Story => ({ title: '', intro: '', stops: [], video: '' })
export function videoId(value: string) {
  try {
    const u = new URL(value.trim())
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return ''
    const id =
      u.hostname === 'youtu.be'
        ? u.pathname.slice(1)
        : ['youtube.com', 'm.youtube.com', 'www.youtube.com'].includes(u.hostname)
          ? u.pathname === '/watch'
            ? u.searchParams.get('v')
            : u.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]+)$/)?.[1]
          : null
    return id && /^[\w-]{11}$/.test(id) ? id : ''
  } catch {
    return ''
  }
}
const validText = (s: unknown, n: number): s is string =>
  typeof s === 'string' && s.length <= n && !/[\0-\x08\x0b\x0c\x0e-\x1f]/.test(s)
export function readStory(value: unknown): Story | null {
  const s = value as Story
  if (
    !validText(s?.title, 100) ||
    !validText(s.intro, 2000) ||
    !validText(s.video, 240) ||
    (s.video && !videoId(s.video)) ||
    !Array.isArray(s.stops) ||
    s.stops.length > 12 ||
    !s.stops.every((t) => validText(t, 80) && t.trim())
  )
    return null
  return {
    title: s.title.trim(),
    intro: s.intro.trim(),
    video: s.video ? 'https://www.youtube.com/watch?v=' + videoId(s.video) : '',
    stops: s.stops.map((t) => t.trim()),
  }
}
export function readSummary(value: unknown): DaySummary | null {
  const s = value as DaySummary
  const count = (n: number) => Number.isSafeInteger(n) && n >= 0
  if (
    !count(s?.activity) ||
    !Array.isArray(s.periods) ||
    s.periods.length !== 3 ||
    !s.periods.every(count) ||
    !Array.isArray(s.videos) ||
    s.videos.length > 8 ||
    !s.videos.every(
      (v) => validText(v?.title, 120) && validText(v.id, 11) && /^[\w-]{11}$/.test(v.id),
    )
  )
    return null
  return s
}
// Local edits only. No command can save, publish, or supply a media ID.
export function refine(text: string, story: Story, ids: number[]) {
  const request = text.trim()
  const match = request.match(/^move (?:photo )?(\d+) to (?:position )?(\d+)$/i)
  if (match) {
    const from = Number(match[1]) - 1,
      to = Number(match[2]) - 1
    if (!ids[from] || !ids[to]) return null
    const order = [...ids]
    order.splice(to, 0, order.splice(from, 1)[0])
    return { story, ids: order }
  }
  if (/^reverse (?:the )?photos$/i.test(request)) return { story, ids: [...ids].reverse() }
  const edit = request.match(
    /^(title it|change title to|add stop|add video|replace intro with|add paragraph) (.+)$/i,
  )
  if (!edit) return null
  const [, verb, value] = edit
  const next = { ...story }
  switch (verb.toLowerCase()) {
    case 'title it':
    case 'change title to':
      next.title = value
      break
    case 'add stop':
      next.stops = [...story.stops, value]
      break
    case 'add video':
      next.video = value
      break
    case 'add paragraph':
      next.intro = [story.intro, value].filter(Boolean).join('\n\n')
      break
    default:
      next.intro = value
  }
  return readStory(next) ? { story: next, ids } : null
}
