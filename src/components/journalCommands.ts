import { vehicles, profileName, type Vehicle } from './road'
import { entry, miles, type Book } from './journeyMath'

export const vehicleIntent = (text: string) =>
  /^(?:add vehicle |rename vehicle |log drive |show mileage for )/i.test(text.trim())
type Proposal = { label: string; action?: 'trip' | 'profile'; values?: Record<string, unknown> }
export function propose(raw: string, book: Book): Proposal | null {
  const text = raw.trim()
  const names = { ...vehicles, ...book.profiles }
  const active = (Object.keys(names) as Vehicle[]).filter(
    (k) => k !== 'none' && (!/^v[1-4]$/.test(k) || book.profiles?.[k]),
  )
  const find = (v: string) => active.find((k) => names[k].toLowerCase() === v.trim().toLowerCase())
  const report = text.match(/^show mileage for (.+?)\??$/i)
  if (report) {
    const slot = find(report[1])
    if (!slot) return null
    const r = book.report?.find((r) => r.slot === slot)
    return {
      label:
        names[slot] +
        ' · ' +
        book.day.slice(0, 7) +
        ' · ' +
        (r?.trips ?? 0) +
        ' drives · ' +
        miles(r?.manual ?? 0) +
        ' mi odometer · ' +
        miles(r?.gps ?? 0) +
        ' mi GPS',
    }
  }
  const rename = text.match(/^rename vehicle (.+?) to (.+)$/i)
  const add = text.match(/^add vehicle (.+)$/i)
  if (add || rename) {
    const slot = rename
      ? find(rename[1])
      : (['v1', 'v2', 'v3', 'v4'] as Vehicle[]).find((k) => !book.profiles?.[k])
    const name = (rename?.[2] ?? add?.[1] ?? '').trim()
    if (
      !slot ||
      !profileName(name) ||
      Object.values(names).some((v) => v.toLowerCase() === name.toLowerCase())
    )
      return null
    return {
      label: rename
        ? 'Rename ' + names[slot] + ' to ' + name + ' across past reports and exports'
        : 'Add vehicle · ' + name,
      action: 'profile',
      values: { slot, name },
    }
  }
  const drive = text.match(/^log drive (.+?) from ([\d.,]+) to ([\d.,]+) for (.+)$/i)
  if (!drive) return null
  const vehicle = find(drive[1])
  if (!vehicle) return null
  const values = { vehicle, start: drive[2], end: drive[3], label: drive[4] }
  const trip = entry({ action: 'trip', ...values })
  if (!trip) return null
  return {
    label:
      book.day +
      ' · ' +
      names[vehicle] +
      ' · ' +
      values.label +
      ' · ' +
      values.start +
      ' → ' +
      values.end +
      ' · ' +
      miles(Number(trip.end) - Number(trip.start)) +
      ' mi',
    action: 'trip',
    values,
  }
}
export const questNames = {
  photos: 'Photographs',
  receipts: 'Receipts',
  mileage: 'Mileage',
  videos: 'Videos',
  journal: 'Journal check-in',
}
export type QuestKind = keyof typeof questNames
export type Decision = { day: string; kind: QuestKind; state: 'done' | 'dismissed' }
export type Morning = {
  hours?: { hour: number; photos: number; receipts: number; drives: number; videos: number }[]
  decisions?: Decision[]
  history?: Decision[]
  day: string
  photos: number
  receipts: number
  trips: number
  videos: number
  tenths: number
}
export function morningCard(raw: unknown, day: string) {
  const data = raw as Morning
  if (
    !data ||
    data.day !== day ||
    (data.hours !== undefined &&
      (!Array.isArray(data.hours) ||
        data.hours.length > 25 ||
        !data.hours.every(
          (h) =>
            h &&
            Number.isInteger(h.hour) &&
            h.hour >= 0 &&
            h.hour <= 24 &&
            [h.photos, h.receipts, h.drives, h.videos].every(
              (v) => Number.isSafeInteger(v) && v >= 0,
            ),
        ))) ||
    ![data.photos, data.receipts, data.trips, data.videos, data.tenths].every(
      (n) => Number.isSafeInteger(n) && n >= 0,
    )
  )
    return null
  return data
}
export function quests(day: Morning) {
  const items: { kind: QuestKind; label: string; draft?: string }[] = []
  if (day.photos)
    items.push({
      kind: 'photos',
      label: day.trips ? 'Pair photos with the drive' : 'Pick the day’s photographs',
      draft: 'Show my daily briefing for ' + day.day,
    })
  if (day.receipts)
    items.push({
      kind: 'receipts',
      label: day.trips ? 'Compare receipts with mileage' : 'Check receipts against the odometer',
    })
  if (day.trips && !day.receipts)
    items.push({ kind: 'mileage', label: 'Review the mileage report' })
  if (day.videos && !day.photos) items.push({ kind: 'videos', label: 'Review linked videos' })
  if (!items.length) items.push({ kind: 'journal', label: 'Check the daily journal' })
  return items.filter((t) => !day.decisions?.some((d) => d.day === day.day && d.kind === t.kind))
}

export function questIntent(text: string) {
  const m =
    /^(?:(show)(?: my)? (?:quests|quest history|daily timeline)|(?:mark (?:my )?(photos|receipts|mileage|videos|journal) quest done|(dismiss|undo) (?:my )?(photos|receipts|mileage|videos|journal) quest))(?: (?:for )?(today|yesterday|20\d{2}-\d\d-\d\d))?[.!?]?$/i.exec(
      text.trim(),
    )
  if (!m) return null
  const date = m[5]?.toLowerCase() || 'today'
  if (
    date.startsWith('20') &&
    (!Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)
  )
    return null
  const kind = (m[2] || m[4])?.toLowerCase() as QuestKind | undefined
  return {
    date,
    kind,
    state: m[1] ? 'view' : m[2] ? 'done' : m[3].toLowerCase() === 'undo' ? 'undo' : 'dismissed',
  }
}
export function questProposal(text: string, brief: Morning) {
  const intent = questIntent(text)
  if (!intent?.kind) return null
  const { kind, state } = intent
  const allowed =
    state === 'undo'
      ? brief.decisions?.some((d) => d.day === brief.day && d.kind === kind)
      : quests(brief).some((q) => q.kind === kind)
  return allowed
    ? {
        kind,
        state,
        label:
          (state === 'done' ? 'Complete' : state === 'undo' ? 'Undo' : 'Dismiss') +
          ' · ' +
          questNames[kind] +
          ' · ' +
          brief.day,
      }
    : null
}

// Keep the public lead independent of receipt details, mileage, routes and log times.
export function storyLead(brief: Morning, selected: string[]) {
  const hours = brief.hours || []
  const beats = hours.filter((h) => h.hour < 24)
  const prompts = [
    beats.some((h) => h.drives && h.photos)
      ? 'Which photograph tells the story of a stop on the drive?'
      : null,
    beats.some((h) => h.receipts)
      ? 'Was there a stop worth describing without sharing a receipt?'
      : null,
    brief.videos ? 'Which clip adds something the stills missed?' : null,
    hours.some((h) => h.hour === 24) ? 'Check the order of entries logged on another date.' : null,
  ].filter((x): x is string => !!x)
  const periods = selected
    .filter((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))
    .map((t) =>
      Number(t.slice(0, 2)) < 12 ? 'morning' : Number(t.slice(0, 2)) < 18 ? 'afternoon' : 'evening',
    )
  if (!periods.length) return { prompts, title: '', intro: '' }
  const first = periods[0],
    last = periods[periods.length - 1]
  const title = periods.every((p) => p === first)
    ? first[0].toUpperCase() + first.slice(1) + ' in pictures'
    : 'A day in photographs'
  const intro = periods.every((p) => p === first)
    ? 'A closer look at the ' +
      first +
      ', ' +
      (selected.length === 1 ? 'in a single frame.' : 'one frame at a time.')
    : 'This story opens in the ' + first + ' and closes in the ' + last + '.'
  return { prompts, title, intro }
}
