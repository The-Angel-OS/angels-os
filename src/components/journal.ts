export type Video = { id: string; title: string }
// Timeline is already ordered by source timestamp. Keep both ends and prefer an interior photo close to a private sync event.
export function sequence<T extends { time: string }>(items: T[], anchors: number[] = []) {
  if (items.length <= 3) return items
  const mid = Math.floor(items.length / 2)
  let pick = mid,
    best = 31
  for (let i = 1; i < items.length - 1; i++) {
    const [h, m] = items[i].time.split(':').map(Number)
    for (const anchor of anchors) {
      const delta = Math.abs(h * 60 + m - anchor)
      if (delta < best || (delta === best && Math.abs(i - mid) < Math.abs(pick - mid))) {
        best = delta
        pick = i
      }
    }
  }
  return [items[0], items[pick], items[items.length - 1]]
}
export type DaySummary = {
  anchors?: number[]
  receipts?: number
  trips?: number
  tenths?: number
  linked?: number
  activity: number
  videos: Video[]
  periods: number[]
}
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
    (s.anchors !== undefined &&
      (!Array.isArray(s.anchors) ||
        s.anchors.length > 1440 ||
        !s.anchors.every((m) => Number.isInteger(m) && m >= 0 && m < 1440))) ||
    [s.receipts, s.trips, s.tenths, s.linked].some((n) => n !== undefined && !count(n)) ||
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
  const swap = request.match(/^swap photos? (\d+) (?:and|with) (\d+)$/i)
  if (swap) {
    const a = Number(swap[1]) - 1,
      b = Number(swap[2]) - 1
    if (!ids[a] || !ids[b] || a === b) return null
    const order = [...ids]
    ;[order[a], order[b]] = [order[b], order[a]]
    return { story, ids: order }
  }
  const removal = request.match(/^remove (photo|stop|paragraph) (\d+)$/i)
  if (removal) {
    const index = Number(removal[2]) - 1
    const kind = removal[1].toLowerCase()
    if (kind === 'photo')
      return ids.length > 1 && ids[index] ? { story, ids: ids.filter((_, i) => i !== index) } : null
    const items = kind === 'stop' ? story.stops : story.intro.split(/\n+/).filter(Boolean)
    if (!items[index]) return null
    const kept = items.filter((_, i) => i !== index)
    return {
      story: kind === 'stop' ? { ...story, stops: kept } : { ...story, intro: kept.join('\n\n') },
      ids,
    }
  }
  if (/^remove video$/i.test(request)) return { story: { ...story, video: '' }, ids }
  const replace = request.match(/^replace (stop|paragraph) (\d+) with (.+)$/i)
  if (replace) {
    const index = Number(replace[2]) - 1,
      stop = replace[1].toLowerCase() === 'stop'
    const revised = stop ? [...story.stops] : story.intro.split(/\n+/).filter(Boolean)
    if (!revised[index]) return null
    revised[index] = replace[3].trim()
    const next = stop ? { ...story, stops: revised } : { ...story, intro: revised.join('\n\n') }
    return readStory(next) ? { story: next, ids } : null
  }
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
