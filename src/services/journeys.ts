export type Visit = { visitor: string; path: string; at: string }
export type Stop = { path: string; gap: number | null }
export type Journey = { steps: Stop[]; truncated: boolean }
export function publicRoute(path: string) {
  const clean = path.split(/[?#]/)[0].replace(/^\/(en|fr|es|de|pt|it)(?=\/|$)/, '') || '/'
  if (/^\/(?:shop|learn|community|posts|products|works|videos|events)?\/?$/.test(clean))
    return clean
  if (/^\/(posts|products|works|videos|events)\/[a-z0-9][a-z0-9-]{0,98}\/?$/i.test(clean))
    return clean
  return null
}
// Input is newest first. Keep identifiers server-side. An unknown route ends a trail.
export function journeys(rows: Visit[]): Journey[] {
  const recent = new Map<string, { stamp: number; journey: Journey }>()
  const all: Journey[] = []
  for (const r of rows) {
    const path = publicRoute(r.path)
    const stamp = new Date(r.at).getTime()
    if (!r.visitor || !path || !Number.isFinite(stamp)) {
      recent.delete(r.visitor)
      continue
    }
    const key = r.visitor
    const last = recent.get(key)
    const same =
      last &&
      last.stamp >= stamp &&
      last.stamp - stamp < 1800000 &&
      Math.floor(last.stamp / 86400000) === Math.floor(stamp / 86400000)
    const journey: Journey = same ? last.journey : { steps: [], truncated: false }
    if (!same) all.push(journey)
    if (journey.steps.length < 30)
      journey.steps.unshift({ path, gap: same ? Math.floor((last.stamp - stamp) / 1000) : null })
    else journey.truncated = true
    recent.set(key, { stamp, journey })
  }
  return all.filter((j) => j.steps.length > 1).slice(0, 25)
}
export const journeyKey = 'angel.journey.local.1'
export type LocalStop = { path: string; ms: number }
export function readTest(raw: string | null): LocalStop[] | null {
  if (!raw) return null
  try {
    const data = JSON.parse(raw)
    if (
      !Array.isArray(data) ||
      data.length > 60 ||
      !data.every(
        (x) =>
          x &&
          typeof x.path === 'string' &&
          publicRoute(x.path) === x.path &&
          Number.isFinite(x.ms) &&
          x.ms >= 0,
      )
    )
      return null
    return data
  } catch {
    return null
  }
}
