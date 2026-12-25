export type DiscoverySetting = { enabled: boolean; heading: string; topics: string }
export function discoverySetting(raw: unknown): DiscoverySetting | undefined {
  if (!raw || typeof raw !== 'object') return
  const v = raw as Partial<DiscoverySetting>
  if (typeof v.enabled !== 'boolean') return
  const line = (x: unknown) =>
    typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, 80) : ''
  return { enabled: v.enabled, heading: line(v.heading), topics: line(v.topics) }
}
export function topicsFor(value: string) {
  return Array.from(
    new Set(
      value
        .split(',')
        .map((t) => t.trim())
        .filter((t) => t.length >= 2),
    ),
  ).slice(0, 4)
}
type Story = { id: number; title: string; slug?: string | null }
export function picks<T extends Story>(
  source: T[],
  terms: string[],
  day: number,
  hidden: number[],
  exclude?: string,
) {
  const seen = new Set(hidden)
  const selected: T[] = []
  const names = new Set<string>()
  const candidates = source.filter(
    (s) =>
      s.slug && s.slug !== exclude && /^[a-z0-9-]+$/i.test(s.slug) && s.title && !seen.has(s.id),
  )
  const next = (rows: T[], seed: number) => {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[(i + seed) % rows.length]
      const name = row.title
        .replace(/^\d{6}\s+(?:\d{4}\s+){0,2}/, '')
        .replace(/\s+part\s+\w+$/i, '')
        .toLowerCase()
      if (!name || names.has(name) || seen.has(row.id)) continue
      seen.add(row.id)
      names.add(name)
      selected.push(row)
      return
    }
  }
  for (const term of terms) {
    if (selected.length === 2) break
    next(
      candidates.filter((s) => s.title.toLowerCase().includes(term.toLowerCase())),
      day,
    )
  }
  for (let i = 0; i < 3 && selected.length < 3; i++) next(candidates, day + i)
  return selected
}

export const places = ['Reddick', 'Ocala', 'Clearwater', 'Safety Harbor', 'Flemington', 'I-75']
export function drivePlace(area: unknown, title: string) {
  return (
    places.find((p) => p === area) ||
    places.find((p) => title.toLowerCase().includes(p.toLowerCase()))
  )
}
