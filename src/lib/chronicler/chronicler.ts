/**
 * The Chronicler — pure core (no I/O).
 *
 * Pipeline:  YouTube transcript chunks (post_transcript_chunks)
 *              → MAP   : Gemini extracts dated/geo-tagged facts per video
 *              → LEDGER: additive Time+Geo Fact Ledger (chronicle_facts), every
 *                        fact carries provenance [postId, startSec, quote, granularity]
 *              → REDUCE: timeline (grouped by timeKey × place) → composed
 *                        chapters (chronicle_documents) → one book-length document.
 *
 * Everything in this file is deterministic and unit-tested; network + SQL live in
 * ./gemini.ts and ./store.ts.
 */
import crypto from 'node:crypto'
import {
  createHeadingNode,
  createLexicalContent,
  createLinkNode,
  createRichParagraphNode,
  createTextNode,
} from '@/utilities/lexicalHelpers'

export type Granularity = 'coarse' | 'medium' | 'deep'
export type Lens = 'memoir' | 'history'
export type TimeBasis = 'stated' | 'published' | 'inferred'
export type TimePrecision = 'day' | 'month' | 'year' | 'decade' | 'undated'
export type FactKind = 'event' | 'personal' | 'claim' | 'place' | 'observation'

export const GRANULARITY_MAX_FACTS: Record<Granularity, number> = { coarse: 8, medium: 20, deep: 50 }
const FACT_KINDS: FactKind[] = ['event', 'personal', 'claim', 'place', 'observation']

/** Approximate Gemini 2.5 Flash list pricing (USD per 1M tokens) — for budgeting only. */
export const PRICE_PER_M = { input: 0.3, output: 2.5 }
export function estimateCostUsd(inputTokens: number, outputTokens: number): number {
  return Math.round(((inputTokens / 1e6) * PRICE_PER_M.input + (outputTokens / 1e6) * PRICE_PER_M.output) * 10000) / 10000
}

export function isGranularity(v: unknown): v is Granularity {
  return v === 'coarse' || v === 'medium' || v === 'deep'
}
export function isLens(v: unknown): v is Lens {
  return v === 'memoir' || v === 'history'
}

// ─── Time normalization ─────────────────────────────────────────────────────

export interface NormalizedTime {
  timeKey: string // '1998-06-14' | '1998-06' | '1998' | '1890s' | 'undated'
  timeSort: string // '1998-06-14' | '1998-06-00' | '1998-00-00' | '1890-00-00' | '9999-99-99'
  precision: TimePrecision
}

export const UNDATED: NormalizedTime = { timeKey: 'undated', timeSort: '9999-99-99', precision: 'undated' }

export function normalizeTime(raw: unknown): NormalizedTime {
  if (raw === null || raw === undefined) return UNDATED
  const s = String(raw).trim()
  if (!s) return UNDATED
  let m = /^(\d{3})0s$/.exec(s)
  if (m) return { timeKey: `${m[1]}0s`, timeSort: `${m[1]}0-00-00`, precision: 'decade' }
  m = /^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/.exec(s)
  if (!m) return UNDATED
  const year = Number(m[1])
  if (year < 1 || year > 2100) return UNDATED
  const y = m[1]
  const month = m[2] ? Number(m[2]) : 0
  const day = m[3] ? Number(m[3]) : 0
  if (!month || month < 1 || month > 12) return { timeKey: y, timeSort: `${y}-00-00`, precision: 'year' }
  const mm = String(month).padStart(2, '0')
  if (!day || day < 1 || day > 31) return { timeKey: `${y}-${mm}`, timeSort: `${y}-${mm}-00`, precision: 'month' }
  const dd = String(day).padStart(2, '0')
  return { timeKey: `${y}-${mm}-${dd}`, timeSort: `${y}-${mm}-${dd}`, precision: 'day' }
}

/** Bucket a timeSort into a compose scope ('1998' | '1990s' | '1998-06'). */
export function scopeKeyFor(timeSort: string, period: 'year' | 'decade' | 'month'): string {
  if (timeSort.startsWith('9999')) return 'undated'
  const y = timeSort.slice(0, 4)
  if (period === 'decade') return `${y.slice(0, 3)}0s`
  if (period === 'month') {
    const mm = timeSort.slice(5, 7)
    return mm === '00' ? `${y}` : `${y}-${mm}`
  }
  return y
}

// ─── Small helpers ──────────────────────────────────────────────────────────

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

function normFactText(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

export function factHash(tenantId: number, postId: number, timeKey: string, fact: string): string {
  return crypto.createHash('sha1').update(`${tenantId}|${postId}|${timeKey}|${normFactText(fact)}`).digest('hex')
}

export function withTimestamp(url: string | null | undefined, sec: number | null | undefined): string | null {
  if (!url) return null
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return url
  try {
    const u = new URL(url)
    u.searchParams.set('t', `${Math.max(0, Math.floor(sec))}s`)
    return u.toString()
  } catch {
    return url
  }
}

export function formatClock(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return ''
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

// ─── MAP pass: prompt + parse ───────────────────────────────────────────────

export interface TranscriptChunk {
  startSec: number | null
  content: string
}

/** Render chunks as `[t=123] text` lines and split into windows under maxChars. */
export function buildTranscriptWindows(chunks: TranscriptChunk[], maxChars = 90_000): string[] {
  const windows: string[] = []
  let cur = ''
  for (const c of chunks) {
    const line = `[t=${c.startSec ?? 0}] ${c.content.replace(/\s+/g, ' ').trim()}\n`
    if (cur && cur.length + line.length > maxChars) {
      windows.push(cur)
      cur = ''
    }
    cur += line
  }
  if (cur) windows.push(cur)
  return windows
}

export interface MapPromptInput {
  channelName: string
  videoTitle: string
  publishedOn: string | null
  videoUrl: string | null
  transcript: string
  granularity: Granularity
  lens: Lens
  windowLabel?: string
  template?: ChronicleTemplate | null
}

// ─── Configurable Extraction & Enhanced Report Templates ────────────────────

export type ChroniclePresetId = 'trip_memoir' | 'history_dossier' | 'creator_doc' | 'custom'

export interface ChronicleTemplate {
  preset: ChroniclePresetId
  lens: Lens
  voice: string
  lookFor: string[]
  ignore: string[]
  reportSections: string[]
  maxFactsPerVideo: number
  includeTimestampLinks: boolean
}

export const CHRONICLE_PRESETS: Record<Exclude<ChroniclePresetId, 'custom'>, ChronicleTemplate> = {
  trip_memoir: {
    preset: 'trip_memoir',
    lens: 'memoir',
    voice:
      'Warm, grounded narrative — faithful to the speakers’ actual words, vivid on places and dialog, never cheesy. Refer to the hosts and dogs naturally by name (Ken, Tyler/Ty, and their dogs Daisy, Mika, and Max in their black 2012 Ford Escape XLT) — never use robotic labels like "the male speaker" or "the female occupant".',
    lookFor: [
      'Dates, eras, and trip days (stated or anchored to publish date)',
      'Named places, routes, roads, landmarks, and stops (with coordinates when clear)',
      'Conversations between Ken and Tyler (Ty), mentions of Daisy, Mika, and Max, and key verbatim dialog moments with timestamps',
      'Turning points, ministry or personal reflections, radio/music vibe (e.g. SXM Chill Ch 55), and memorable observations',
    ],
    ignore: [
      'Like/subscribe/bell reminders and sponsor reads',
      'Mic checks, camera adjustments, and repetitive intros/outros',
    ],
    reportSections: [
      'Overview',
      'Route & Stops',
      'Key Dialog Moments',
      'People & Places',
      'Reflections & Takeaways',
    ],
    maxFactsPerVideo: 20,
    includeTimestampLinks: true,
  },
  history_dossier: {
    preset: 'history_dossier',
    lens: 'history',
    voice: 'Careful, analytical researcher — presents claims clearly as claims with dates, places, and citations.',
    lookFor: [
      'Specific years, decades, construction/fire dates, and census figures cited',
      'Named buildings, world’s fairs, star forts, train stations, and geographic locations',
      'Architects, builders, historical figures, and primary documents referenced',
      'Core anomalies, contradictions, or open research questions raised by the speaker',
    ],
    ignore: [
      'Channel housekeeping, merch plugs, and like/subscribe reminders',
      'Off-topic banter unrelated to the historical subject',
    ],
    reportSections: [
      'Core Thesis',
      'Key Sites & Structures Cited',
      'Timeline & Evidence',
      'Key Quotes & Moments',
      'Open Questions',
    ],
    maxFactsPerVideo: 24,
    includeTimestampLinks: true,
  },
  creator_doc: {
    preset: 'creator_doc',
    lens: 'memoir',
    voice: 'Clear, engaging editorial prose — crisp summaries with direct quotes and practical takeaways.',
    lookFor: [
      'Key announcements, milestones, launches, and creative decisions',
      'Named collaborators, guests, tools, and locations',
      'Standout verbatim quotes and story beats with timestamps',
      'Lessons learned and actionable takeaways for the audience',
    ],
    ignore: [
      'Sponsor reads, housekeeping, and repetitive calls to action',
    ],
    reportSections: [
      'Summary',
      'Key Moments & Dialog',
      'Highlights & Details',
      'Takeaways',
    ],
    maxFactsPerVideo: 16,
    includeTimestampLinks: true,
  },
}

export const DEFAULT_CHRONICLE_TEMPLATE: ChronicleTemplate = CHRONICLE_PRESETS.trip_memoir

function cleanStringList(input: unknown, fallback: string[], maxItems = 12): string[] {
  if (!Array.isArray(input)) return [...fallback]
  const cleaned = input
    .filter((v): v is string => typeof v === 'string')
    .map((s) => s.replace(/\s+/g, ' ').trim().slice(0, 220))
    .filter(Boolean)
    .slice(0, maxItems)
  return cleaned.length ? cleaned : [...fallback]
}

export function normalizeChronicleTemplate(raw: unknown): ChronicleTemplate {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_CHRONICLE_TEMPLATE }
  const obj = raw as Record<string, unknown>
  const presetRaw = String(obj.preset || '')
  const preset: ChroniclePresetId =
    presetRaw === 'trip_memoir' ||
    presetRaw === 'history_dossier' ||
    presetRaw === 'creator_doc' ||
    presetRaw === 'custom'
      ? presetRaw
      : 'custom'
  const base = preset !== 'custom' ? CHRONICLE_PRESETS[preset] : DEFAULT_CHRONICLE_TEMPLATE
  const lens: Lens = isLens(obj.lens) ? obj.lens : base.lens
  const voice =
    typeof obj.voice === 'string' && obj.voice.trim()
      ? obj.voice.replace(/\s+/g, ' ').trim().slice(0, 400)
      : base.voice
  const maxRaw = Number(obj.maxFactsPerVideo)
  const maxFactsPerVideo = Number.isFinite(maxRaw)
    ? Math.min(Math.max(Math.round(maxRaw), 4), 50)
    : base.maxFactsPerVideo
  return {
    preset,
    lens,
    voice,
    lookFor: cleanStringList(obj.lookFor, base.lookFor),
    ignore: cleanStringList(obj.ignore, base.ignore),
    reportSections: cleanStringList(obj.reportSections, base.reportSections, 8),
    maxFactsPerVideo,
    includeTimestampLinks:
      typeof obj.includeTimestampLinks === 'boolean' ? obj.includeTimestampLinks : base.includeTimestampLinks,
  }
}

export function buildMapPrompt(p: MapPromptInput): string {
  const tpl = p.template || null
  const max = Math.min(GRANULARITY_MAX_FACTS[p.granularity], tpl?.maxFactsPerVideo || GRANULARITY_MAX_FACTS[p.granularity])
  const focus =
    p.lens === 'memoir'
      ? `FOCUS (memoir lens): the creator's lived story — trips, places visited, people met, ministry moments, milestones, decisions, recollections of their past ("back in 1998 I…"), and notable things they saw. Use basis "published" with the publish date for things happening in the video itself.`
      : `FOCUS (history lens): historical claims and evidence — dated events, structures, builders, fires, expositions, census figures, documents cited, and named places. Record what the speaker CLAIMS; do not judge truth. Use basis "stated" for dates the speaker gives; only use "published" for events about the recording itself.`
  const lookForBlock = tpl?.lookFor?.length
    ? ['PRIORITIZE CAPTURING:', ...tpl.lookFor.map((item) => `- ${item}`), '']
    : []
  const ignoreBlock = tpl?.ignore?.length
    ? ['SKIP / IGNORE:', ...tpl.ignore.map((item) => `- ${item}`), '']
    : []
  return [
    `You are The Chronicler, building an additive Time+Geo Fact Ledger from a YouTube transcript.`,
    `Channel: ${p.channelName}`,
    `Video: ${p.videoTitle}`,
    `Published: ${p.publishedOn || 'unknown'}`,
    p.videoUrl ? `URL: ${p.videoUrl}` : '',
    p.windowLabel ? `Transcript part: ${p.windowLabel}` : '',
    '',
    focus,
    '',
    ...lookForBlock,
    ...ignoreBlock,
    `Extract at most ${max} of the most significant, distinct facts. Rules:`,
    `- "fact": one self-contained sentence (third person, past tense), understandable without the video.`,
    `- "date": "YYYY-MM-DD", "YYYY-MM", "YYYY", or "YYY0s" (decade). null if genuinely timeless/unknown. Never invent precision.`,
    `- "basis": "stated" (speaker said the date), "published" (inferred from publish date), or "inferred" (from context clues).`,
    `- "place": {"name": "City, State/Country or landmark", "lat": number|null, "lng": number|null} or null. Only give coordinates for places you can locate confidently.`,
    `- "entities": up to 6 names of people, organizations, structures, or events.`,
    `- "kind": one of ${FACT_KINDS.join(', ')}.`,
    `- "startSec": the [t=N] marker nearest where this is said.`,
    `- "quote": a short verbatim excerpt (<= 200 chars) supporting the fact.`,
    `Skip greetings, sponsor reads, subscribe requests, and filler.`,
    '',
    `Respond with JSON only: {"facts":[{"fact":"","date":null,"basis":"stated","place":null,"entities":[],"kind":"event","startSec":0,"quote":""}]}`,
    '',
    'TRANSCRIPT:',
    p.transcript,
  ]
    .filter((l) => l !== '')
    .join('\n')
}

export function buildReportPrompt(p: {
  channelName: string
  videoTitle: string
  publishedOn: string | null
  videoUrl: string | null
  transcript: string
  template?: ChronicleTemplate | null
}): string {
  const tpl = p.template || DEFAULT_CHRONICLE_TEMPLATE
  const sections = tpl.reportSections.map((s) => `## ${s}`).join('\n')
  return [
    `You are The Chronicler rewriting a YouTube video transcript into a complete, publication-ready Enhanced Post Report.`,
    `Channel: ${p.channelName}`,
    `Video: ${p.videoTitle}`,
    `Published: ${p.publishedOn || 'unknown'}`,
    p.videoUrl ? `Video URL: ${p.videoUrl}` : '',
    '',
    `Voice & Style: ${tpl.voice}`,
    '',
    `What to highlight:`,
    ...tpl.lookFor.map((item) => `- ${item}`),
    '',
    `What to skip:`,
    ...tpl.ignore.map((item) => `- ${item}`),
    '',
    `Output Rules:`,
    `- Write clean Markdown using ONLY level-2 (##) and level-3 (###) headings — NEVER use a level-1 (#) heading.`,
    `- Organize the report using these sections (omit any section that genuinely has no material in the transcript):`,
    sections,
    `- When highlighting a key dialog moment or notable quote, include the speaker's verbatim words in quotes and cite the nearest timestamp marker as [t=SECONDS] (example: [t=245]).`,
    `- Use only information present in the transcript — never invent stops, people, dates, or quotes.`,
    `- Aim for 450–1200 words of crisp, engaging, self-contained reading.`,
    '',
    'TRANSCRIPT:',
    p.transcript,
  ]
    .filter((l) => l !== '')
    .join('\n')
}

/**
 * Replace `[t=123]` tokens in a generated report with clickable `[2:03](url&t=123s)` links
 * (or `[2:03]` plain labels when no videoUrl is available).
 */
export function resolveReportTimestamps(markdown: string, videoUrl: string | null | undefined): string {
  return markdown.replace(/\[t=(\d+)\]/gi, (_m, secStr: string) => {
    const sec = Number(secStr)
    const label = formatClock(sec) || '0:00'
    const href = withTimestamp(videoUrl, sec)
    return href ? `[▶ ${label}](${href})` : `[${label}]`
  })
}

export interface ExtractedFact {
  fact: string
  time: NormalizedTime
  basis: TimeBasis
  placeName: string | null
  placeSlug: string | null
  lat: number | null
  lng: number | null
  entities: string[]
  kind: FactKind
  startSec: number | null
  quote: string | null
}

function stripFences(text: string): string {
  return text.replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim()
}

function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

/** Validate + normalize Gemini map output. Never throws; drops malformed facts. */
export function parseMapResponse(text: string, maxFacts = 50): ExtractedFact[] {
  let data: unknown
  try {
    data = JSON.parse(stripFences(text))
  } catch {
    return []
  }
  const arr = Array.isArray(data) ? data : (data as { facts?: unknown })?.facts
  if (!Array.isArray(arr)) return []
  const out: ExtractedFact[] = []
  for (const raw of arr) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const fact = typeof r.fact === 'string' ? r.fact.replace(/\s+/g, ' ').trim().slice(0, 500) : ''
    if (fact.length < 8) continue
    const time = normalizeTime(r.date)
    const basis: TimeBasis = r.basis === 'published' || r.basis === 'inferred' ? r.basis : 'stated'
    const place = r.place && typeof r.place === 'object' ? (r.place as Record<string, unknown>) : null
    const placeName = place && typeof place.name === 'string' && place.name.trim() ? place.name.trim().slice(0, 160) : null
    let lat = place ? num(place.lat) : null
    let lng = place ? num(place.lng) : null
    if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) {
      lat = null
      lng = null
    }
    const entities = Array.isArray(r.entities)
      ? r.entities.filter((e): e is string => typeof e === 'string' && e.trim() !== '').map((e) => e.trim().slice(0, 80)).slice(0, 6)
      : []
    const kind = FACT_KINDS.includes(r.kind as FactKind) ? (r.kind as FactKind) : 'event'
    const ss = num(r.startSec)
    const quote = typeof r.quote === 'string' && r.quote.trim() ? r.quote.replace(/\s+/g, ' ').trim().slice(0, 300) : null
    out.push({
      fact,
      time,
      basis,
      placeName,
      placeSlug: placeName ? slugify(placeName) || null : null,
      lat,
      lng,
      entities,
      kind,
      startSec: ss !== null && ss >= 0 ? Math.floor(ss) : null,
      quote,
    })
    if (out.length >= maxFacts) break
  }
  return out
}

// ─── LEDGER / timeline ──────────────────────────────────────────────────────

export interface LedgerFactRow {
  id: number
  postId: number
  postSlug: string | null
  postTitle: string | null
  granularity: string
  timeKey: string
  timeSort: string
  basis: string
  placeName: string | null
  placeSlug: string | null
  lat: number | null
  lng: number | null
  entities: string[]
  kind: string
  fact: string
  quote: string | null
  startSec: number | null
  sourceUrl: string | null
}

export interface LedgerSource {
  factId: number
  postId: number
  postSlug: string | null
  postTitle: string | null
  startSec: number | null
  quote: string | null
  url: string | null
  granularity: string
}

export interface LedgerEntry {
  timeKey: string
  timeSort: string
  placeName: string | null
  placeSlug: string | null
  lat: number | null
  lng: number | null
  facts: Array<{ fact: string; kind: string; basis: string; entities: string[]; sources: LedgerSource[] }>
}

/** Group facts by (timeKey × place) and merge duplicate fact text into one entry with many sources. */
export function buildLedger(rows: LedgerFactRow[]): LedgerEntry[] {
  const groups = new Map<string, LedgerEntry>()
  for (const r of rows) {
    const key = `${r.timeKey}|${r.placeSlug || '_'}`
    let g = groups.get(key)
    if (!g) {
      g = { timeKey: r.timeKey, timeSort: r.timeSort, placeName: r.placeName, placeSlug: r.placeSlug, lat: r.lat, lng: r.lng, facts: [] }
      groups.set(key, g)
    }
    if (g.lat === null && r.lat !== null) {
      g.lat = r.lat
      g.lng = r.lng
    }
    const src: LedgerSource = {
      factId: r.id,
      postId: r.postId,
      postSlug: r.postSlug,
      postTitle: r.postTitle,
      startSec: r.startSec,
      quote: r.quote,
      url: r.sourceUrl,
      granularity: r.granularity,
    }
    const n = normFactText(r.fact)
    const existing = g.facts.find((f) => normFactText(f.fact) === n)
    if (existing) {
      existing.sources.push(src)
      for (const e of r.entities) if (!existing.entities.includes(e)) existing.entities.push(e)
    } else {
      g.facts.push({ fact: r.fact, kind: r.kind, basis: r.basis, entities: [...r.entities], sources: [src] })
    }
  }
  return [...groups.values()].sort((a, b) =>
    a.timeSort === b.timeSort ? (a.placeName || '').localeCompare(b.placeName || '') : a.timeSort.localeCompare(b.timeSort),
  )
}

export function renderTimelineMarkdown(entries: LedgerEntry[], title: string): string {
  const lines: string[] = [`# ${title}`, '']
  let lastHeader = ''
  for (const e of entries) {
    const header = e.timeKey === 'undated' ? 'Undated' : e.timeKey.endsWith('s') ? e.timeKey : e.timeKey.slice(0, 4)
    if (header !== lastHeader) {
      lines.push(`## ${header}`, '')
      lastHeader = header
    }
    lines.push(`### ${e.timeKey === 'undated' ? 'Undated' : e.timeKey}${e.placeName ? ` · ${e.placeName}` : ''}`)
    for (const f of e.facts) {
      const cites = f.sources
        .slice(0, 4)
        .map((s) => (s.url ? `[▶ ${s.postTitle ? s.postTitle.slice(0, 40) : 'video'} ${formatClock(s.startSec)}](${s.url})` : ''))
        .filter(Boolean)
        .join(' · ')
      lines.push(`- ${f.fact}${cites ? ` — ${cites}` : ''}`)
    }
    lines.push('')
  }
  return lines.join('\n')
}

// ─── COMPOSE pass ───────────────────────────────────────────────────────────

export type ComposeStyle = 'memoir' | 'chronicle' | 'history'
export function isComposeStyle(v: unknown): v is ComposeStyle {
  return v === 'memoir' || v === 'chronicle' || v === 'history'
}

export function buildComposePrompt(p: {
  channelName: string
  scopeKey: string
  style: ComposeStyle
  facts: LedgerFactRow[]
  previousSummary?: string | null
}): string {
  const voice =
    p.style === 'memoir'
      ? `Write in warm first-person memoir voice as the creator ("I"), grounded and specific — never saccharine.`
      : p.style === 'history'
        ? `Write as a careful narrative historian. Present the speakers' claims as claims ("the channel argues…"), distinguishing them from documented record.`
        : `Write as an engaging third-person chronicle of the channel's journey.`
  const factLines = p.facts.map(
    (f) =>
      `[F${f.id}] (${f.timeKey}${f.placeName ? ` · ${f.placeName}` : ''}; ${f.kind}) ${f.fact}${f.quote ? ` — "${f.quote}"` : ''}`,
  )
  return [
    `You are The Chronicler composing one chapter of a book for the YouTube channel "${p.channelName}".`,
    `Chapter scope: ${p.scopeKey === 'undated' ? 'Timeless reflections (undated material)' : p.scopeKey}.`,
    voice,
    p.previousSummary ? `Previous chapter ended with: ${p.previousSummary}` : '',
    '',
    `Rules:`,
    `- Use ONLY the facts below. Do not invent events, names, dates, or places.`,
    `- After each sentence that relies on a fact, cite it inline like [F123] (multiple allowed: [F12][F40]).`,
    `- Weave facts into flowing prose organized by time and place; merge duplicates; skip trivia.`,
    `- Start with a level-2 markdown heading (## ) containing an evocative chapter title. Use ### subheadings sparingly.`,
    `- 600–1800 words depending on how much material there is.`,
    '',
    'FACTS:',
    ...factLines,
  ]
    .filter((l) => l !== '')
    .join('\n')
}

/** Replace [F123] markers with numbered footnote links to the exact video timestamp. */
export function linkCitations(
  markdown: string,
  facts: LedgerFactRow[],
  notePrefix = '',
): { markdown: string; citedFactIds: number[] } {
  // Prefix keeps footnote ids unique when chapters are concatenated into one book.
  const pfx = notePrefix ? `${slugify(notePrefix)}-` : ''
  const byId = new Map(facts.map((f) => [f.id, f]))
  const order: number[] = []
  const body = markdown.replace(/\[F(\d+)\]/g, (match, idStr: string) => {
    const id = Number(idStr)
    const f = byId.get(id)
    if (!f) return ''
    let n = order.indexOf(id) + 1
    if (!n) {
      order.push(id)
      n = order.length
    }
    return f.sourceUrl ? `[^${pfx}${n}]` : ''
  })
  const notes = order
    .map((id, i) => {
      const f = byId.get(id)!
      if (!f.sourceUrl) return null
      return `[^${pfx}${i + 1}]: [${f.postTitle || 'Video'} @ ${formatClock(f.startSec) || '0:00'}](${f.sourceUrl})`
    })
    .filter(Boolean)
  return { markdown: notes.length ? `${body.trim()}\n\n${notes.join('\n')}\n` : `${body.trim()}\n`, citedFactIds: order }
}

// ─── Markdown → Payload Lexical (strictly h2/h3/h4, never h1) ───────────────

function parseInlineMarkdown(line: string): unknown[] {
  const children: unknown[] = []
  const tokenRe = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\*\*([^*]+)\*\*/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = tokenRe.exec(line)) !== null) {
    if (m.index > last) children.push(createTextNode(line.slice(last, m.index)))
    if (m[1] && m[2]) {
      children.push(createLinkNode(m[2], m[1], true))
    } else if (m[3]) {
      children.push(createTextNode(m[3], 1)) // format 1 = bold
    }
    last = m.index + m[0].length
  }
  if (last < line.length) children.push(createTextNode(line.slice(last)))
  return children.length ? children : [createTextNode(line)]
}

/**
 * Convert a generated Enhanced Post Markdown report into Payload Lexical JSON.
 * Enforces Bootup §2.C: never emits `h1` nodes (maps `#` and `##` -> `h2`, `###` -> `h3`).
 */
export function markdownToLexicalReport(markdown: string): Record<string, unknown> {
  const nodes: unknown[] = []
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  let paraBuf: string[] = []

  const flushPara = () => {
    if (!paraBuf.length) return
    const text = paraBuf.join(' ').trim()
    paraBuf = []
    if (text) nodes.push(createRichParagraphNode(parseInlineMarkdown(text)))
  }

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line || /^---+$/.test(line)) {
      flushPara()
      continue
    }
    const h = /^(#{1,4})\s+(.+)$/.exec(line)
    if (h) {
      flushPara()
      const level = h[1].length
      const tag: 'h2' | 'h3' | 'h4' = level <= 2 ? 'h2' : level === 3 ? 'h3' : 'h4'
      nodes.push(createHeadingNode(h[2].replace(/\*\*/g, '').trim(), tag))
      continue
    }
    const bullet = /^[-*•]\s+(.+)$/.exec(line)
    if (bullet) {
      flushPara()
      nodes.push(createRichParagraphNode([createTextNode('• '), ...parseInlineMarkdown(bullet[1].trim())]))
      continue
    }
    paraBuf.push(line)
  }
  flushPara()

  if (!nodes.length) nodes.push(createRichParagraphNode([createTextNode('Report generated.')]))
  return createLexicalContent(nodes)
}
