export type Moment = {
  id: number
  time: string
  clock: 'taken' | 'snap' | 'added' | 'synced'
  image: string
}
export type DayPage = {
  kind: 'photo-day'
  version: 1
  items: Moment[]
  total: number
  canDraft: boolean
}
export function dayIntent(question: string) {
  const m = question
    .trim()
    .match(
      /^(?:hey\s+)?(?:leo[,\s]+)?(?:please\s+)?(?:show me|show|review|recap|open)\s+(?:(?:my |the )?(?:photos?|pictures?|day|timeline|(?:daily )?journal|(?:daily )?briefing|mileage|journeys?)(?: from| for)? )?(today|yesterday|\d{4}-\d\d-\d\d)(?:['’]s)?(?: photos?| pictures?| timeline| (?:daily )?journal|mileage|journeys?)?[.?!]*$/i,
    )
  return m?.[1]?.toLowerCase()
}
export function localDay(intent: string, now = new Date()) {
  if (intent !== 'today' && intent !== 'yesterday') return intent
  const day = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - (intent === 'yesterday' ? 1 : 0),
    12,
  )
  return [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0'),
  ].join('-')
}
export function decodeDay(raw: unknown): DayPage {
  const card = raw as DayPage
  if (
    card?.kind !== 'photo-day' ||
    card.version !== 1 ||
    !Number.isSafeInteger(card.total) ||
    card.total < 0 ||
    typeof card.canDraft !== 'boolean' ||
    !Array.isArray(card.items) ||
    card.items.length > 8 ||
    card.items.length > card.total
  )
    throw Error()
  const seen = new Set<number>()
  for (const m of card.items) {
    if (
      !Number.isSafeInteger(m?.id) ||
      m.id <= 0 ||
      seen.has(m.id) ||
      !['taken', 'added', 'snap', 'synced'].includes(m.clock) ||
      typeof m.time !== 'string' ||
      !/^\d{2}:\d{2}$/.test(m.time) ||
      typeof m.image !== 'string' ||
      m.image.length > 200000 ||
      (m.image && !/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(m.image))
    )
      throw Error()
    seen.add(m.id)
  }
  return card
}
