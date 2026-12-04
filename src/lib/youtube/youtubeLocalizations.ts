/**
 * YouTube 21-Language Auto-Dub Localization & Metadata Booster
 *
 * YouTube Auto-Dubbing translates a video's audio track into ~20 additional
 * languages, but leaves the searchable `title` and `description` in English only.
 * This engine:
 *   1. Detects whether a video has YouTube auto-dubbed audio tracks (and their exact languages).
 *   2. Optionally ensures the Angel OS Post has its transcript & reciprocal English
 *      summary/chapters first (preserving any separate narrative/deep-analysis blocks).
 *   3. Translates the video's friendly title + description (preserving `00:00` timestamps)
 *      into all detected auto-dubbed languages via Gemini Flash in 2 compact parallel batches.
 *   4. Pushes `localizations` (and optional English description) back to YouTube in a
 *      single 50-unit `PUT youtube/v3/videos?part=snippet,localizations` call.
 *
 * Zero Postgres schema migrations: tracks localized video IDs & daily quota in
 * SettingService (`YouTubeLocalizations / ledger`).
 */
import type { Payload } from 'payload'

import { getJsonSetting, setJsonSetting } from '@/services/SettingService'
import { extractYouTubeVideoId } from '@/lib/youtube/thumbnailEnhancer'
import {
  pushYouTubeVideoLocalizations,
  type LocalizedVideoText,
} from '@/lib/youtube/youtubeOAuth'
import { fetchYouTubeTranscript } from '@/utilities/youtubeTranscripts'
import { generateReciprocalVideoMeta } from '@/utilities/videoReciprocalMeta'

const ENTITY = 'YouTubeLocalizations'
const ENTITY_ID = 'autodub'
const SETTING_LEDGER = 'ledger'

export interface LanguageDef {
  code: string
  name: string
}

/**
 * The 20 standard YouTube Auto-Dub target languages (verified live on Clearwater Cruisin'
 * alongside `en-US` original = 21 total audio tracks).
 */
export const DEFAULT_AUTODUB_LANGUAGES: LanguageDef[] = [
  { code: 'es', name: 'Spanish' },
  { code: 'pt', name: 'Portuguese (Brazil)' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'it', name: 'Italian' },
  { code: 'nl', name: 'Dutch' },
  { code: 'pl', name: 'Polish' },
  { code: 'ru', name: 'Russian' },
  { code: 'uk', name: 'Ukrainian' },
  { code: 'ja', name: 'Japanese' },
  { code: 'ko', name: 'Korean' },
  { code: 'hi', name: 'Hindi' },
  { code: 'bn', name: 'Bengali' },
  { code: 'pa', name: 'Punjabi' },
  { code: 'ta', name: 'Tamil' },
  { code: 'te', name: 'Telugu' },
  { code: 'ml', name: 'Malayalam' },
  { code: 'id', name: 'Indonesian' },
  { code: 'ar', name: 'Arabic' },
  { code: 'iw', name: 'Hebrew' },
]

const LANG_NAME_BY_CODE = new Map(DEFAULT_AUTODUB_LANGUAGES.map((l) => [l.code, l.name]))

/**
 * Normalizes YouTube audioTrack language codes (e.g. `es-US`, `pt-BR`, `de-DE`, `he`)
 * into canonical YouTube Data API v3 `localizations` keys.
 */
export function normalizeYouTubeLocaleCode(raw: string): string | null {
  const cleaned = (raw || '').trim().replace(/_/g, '-')
  if (!cleaned) return null
  const base = cleaned.split('-')[0].toLowerCase()
  if (base === 'en') return null // skip original English
  if (base === 'he') return 'iw' // YouTube API v3 uses legacy 'iw' for Hebrew
  if (!/^[a-z]{2,3}$/.test(base)) return null
  return base
}

export interface AutoDubDetectionResult {
  checked: boolean
  isAutoDubbed: boolean
  languages: string[]
  rawTrackCount: number
  note?: string
}

/**
 * Inspects a YouTube watch page's `ytInitialPlayerResponse.streamingData.adaptiveFormats`
 * to detect auto-dubbed audio tracks (`audioTrack.isAutoDubbed === true`).
 * Note: Datacenter IPs may occasionally receive a player response without `streamingData`;
 * in that case `checked: false` is returned so callers can decide whether to fallback.
 */
export async function detectYouTubeAutoDubLanguages(
  videoId: string,
): Promise<AutoDubDetectionResult> {
  try {
    const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(12_000),
    })
    if (!res.ok) {
      return {
        checked: false,
        isAutoDubbed: false,
        languages: [],
        rawTrackCount: 0,
        note: `watch_http_${res.status}`,
      }
    }
    const html = await res.text()
    const m = html.match(/var ytInitialPlayerResponse\s*=\s*(\{.+?\});/s)
    if (!m) {
      return {
        checked: false,
        isAutoDubbed: false,
        languages: [],
        rawTrackCount: 0,
        note: 'no_player_response',
      }
    }
    const pr = JSON.parse(m[1]) as {
      streamingData?: {
        adaptiveFormats?: Array<{
          audioTrack?: {
            id?: string
            displayName?: string
            isAutoDubbed?: boolean
          }
        }>
      }
    }
    const formats = pr?.streamingData?.adaptiveFormats || []
    if (formats.length === 0) {
      return {
        checked: false,
        isAutoDubbed: false,
        languages: [],
        rawTrackCount: 0,
        note: 'no_streaming_data_datacenter_gate',
      }
    }

    const dubbedSet = new Set<string>()
    const allTracks = new Set<string>()
    for (const f of formats) {
      const track = f.audioTrack
      if (!track?.id) continue
      const rawLang = track.id.split('.')[0]
      allTracks.add(rawLang)
      if (track.isAutoDubbed) {
        const norm = normalizeYouTubeLocaleCode(rawLang)
        if (norm) dubbedSet.add(norm)
      }
    }

    const languages = Array.from(dubbedSet)
    return {
      checked: true,
      isAutoDubbed: languages.length > 0,
      languages,
      rawTrackCount: allTracks.size,
    }
  } catch (err) {
    return {
      checked: false,
      isAutoDubbed: false,
      languages: [],
      rawTrackCount: 0,
      note: err instanceof Error ? err.message.slice(0, 120) : 'detect_error',
    }
  }
}

async function translateChunkViaGemini(params: {
  title: string
  description: string
  languages: LanguageDef[]
  apiKey: string
  model: string
}): Promise<Record<string, LocalizedVideoText>> {
  const langList = params.languages.map((l) => `- "${l.code}": ${l.name}`).join('\n')
  const prompt = [
    'You are a YouTube SEO localization specialist.',
    'Translate the YouTube video TITLE and DESCRIPTION below into each requested language so native speakers searching in that language naturally discover the video (for example, relaxing 4K dashcam drives, road trips, ride-alongs, background music / sleep drives).',
    'STRICT RULES:',
    '1. Keep every localized "title" strictly <= 92 characters.',
    '2. Keep every "00:00" / "MM:SS" chapter timestamp and URLs intact in the localized "description".',
    '3. Keep the tone warm, natural, and authentic (never robotic).',
    '4. Return ONLY valid JSON mapping each language code to {"title": "...", "description": "..."}. No markdown fences.',
    '',
    'TARGET LANGUAGES:',
    langList,
    '',
    `ORIGINAL ENGLISH TITLE:\n${params.title.slice(0, 100)}`,
    '',
    `ORIGINAL ENGLISH DESCRIPTION:\n${params.description.slice(0, 2600)}`,
  ].join('\n')

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(params.model)}:generateContent?key=${encodeURIComponent(params.apiKey)}`
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: 'application/json',
      },
    }),
    signal: AbortSignal.timeout(45_000),
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`Gemini localization HTTP ${res.status}: ${errText.slice(0, 180)}`)
  }

  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
  }
  const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || '{}'
  const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim()
  const parsed = JSON.parse(cleaned) as Record<string, { title?: string; description?: string }>

  const out: Record<string, LocalizedVideoText> = {}
  for (const lang of params.languages) {
    const item = parsed[lang.code]
    if (item?.title?.trim()) {
      out[lang.code] = {
        title: item.title.trim().slice(0, 98),
        description: (item.description || item.title).trim().slice(0, 4900),
      }
    }
  }
  return out
}

/**
 * Translates a video's English title & description into up to 20 languages using
 * 2 parallel Gemini Flash JSON calls (10 languages per call for speed & reliability).
 */
export async function generateYouTubeLocalizationsViaGemini(params: {
  title: string
  description: string
  languageCodes: string[]
}): Promise<Record<string, LocalizedVideoText>> {
  const apiKey = process.env.GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY || ''
  if (!apiKey) {
    throw new Error('GOOGLE_AI_API_KEY is not configured for Gemini translation.')
  }
  const model = process.env.GOOGLE_MODEL || 'gemini-2.5-flash'

  const uniqueDefs: LanguageDef[] = []
  const seen = new Set<string>()
  for (const raw of params.languageCodes) {
    const code = normalizeYouTubeLocaleCode(raw)
    if (!code || seen.has(code)) continue
    seen.add(code)
    uniqueDefs.push({ code, name: LANG_NAME_BY_CODE.get(code) || code })
  }

  if (uniqueDefs.length === 0) return {}

  const chunks: LanguageDef[][] = []
  for (let i = 0; i < uniqueDefs.length; i += 5) {
    chunks.push(uniqueDefs.slice(i, i + 5))
  }

  const results = await Promise.all(
    chunks.map((languages) =>
      translateChunkViaGemini({
        title: params.title,
        description: params.description,
        languages,
        apiKey,
        model,
      }),
    ),
  )

  return Object.assign({}, ...results)
}

export interface LocalizedVideoLedgerEntry {
  videoId: string
  postId?: number | string
  languages: string[]
  localizedAt: string
  autoDubDetected: boolean
}

export interface YouTubeLocalizationsLedger {
  localized: Record<string, LocalizedVideoLedgerEntry>
  dailyCountDate?: string
  dailyCount?: number
  lastRunAt?: string
}

export async function getYouTubeLocalizationsLedger(
  payload: Payload,
  tenantId: number | string,
): Promise<YouTubeLocalizationsLedger> {
  const ledger = await getJsonSetting<YouTubeLocalizationsLedger>(
    payload,
    { entityName: ENTITY, entityId: ENTITY_ID, tenantId: Number(tenantId) },
    SETTING_LEDGER,
  ).catch(() => null)
  return {
    localized: {},
    ...(ledger || {}),
  }
}

async function saveYouTubeLocalizationsLedger(
  payload: Payload,
  tenantId: number | string,
  ledger: YouTubeLocalizationsLedger,
): Promise<void> {
  await setJsonSetting(
    payload,
    { entityName: ENTITY, entityId: ENTITY_ID, tenantId: Number(tenantId) },
    SETTING_LEDGER,
    ledger,
    { isPrivate: false },
  )
}

export interface LocalizeSingleResult {
  ok: boolean
  skipped?: boolean
  dryRun?: boolean
  videoId: string
  autoDubDetection: AutoDubDetectionResult
  languagesTranslated: string[]
  sampleTranslations?: Record<string, { title: string }>
  reason?: string
}

/**
 * End-to-end localization for a single YouTube video:
 *   1. Detects auto-dubbed languages (or uses explicit/default 20 if requested)
 *   2. Pulls transcript & builds reciprocal summary/chapters if needed
 *   3. Translates title + description into all target languages via Gemini Flash
 *   4. Pushes `localizations` (+ English description if missing chapters) via `videos.update`
 */
export async function localizeSingleYouTubeVideo(
  payload: Payload,
  params: {
    tenantId: number | string
    videoId: string
    rawTitle?: string
    rawDescription?: string
    postId?: number | string
    languages?: string[]
    requireAutoDub?: boolean
    syncDescription?: boolean
    dryRun?: boolean
    force?: boolean
  },
): Promise<LocalizeSingleResult> {
  const ledger = await getYouTubeLocalizationsLedger(payload, params.tenantId)
  if (!params.force && !params.dryRun && ledger.localized[params.videoId]) {
    const prev = ledger.localized[params.videoId]
    return {
      ok: true,
      skipped: true,
      videoId: params.videoId,
      autoDubDetection: {
        checked: true,
        isAutoDubbed: prev.autoDubDetected,
        languages: prev.languages,
        rawTrackCount: prev.languages.length + 1,
      },
      languagesTranslated: prev.languages,
      reason: 'already_localized',
    }
  }

  let detection: AutoDubDetectionResult
  let targetLanguages: string[] = []

  if (params.languages && params.languages.length > 0) {
    detection = { checked: false, isAutoDubbed: true, languages: params.languages, rawTrackCount: 0 }
    targetLanguages = params.languages
  } else if (params.requireAutoDub === false) {
    // Skip slow datacenter watch-page probe when caller explicitly requested all 20 auto-dub languages
    targetLanguages = DEFAULT_AUTODUB_LANGUAGES.map((l) => l.code)
    detection = {
      checked: false,
      isAutoDubbed: true,
      languages: targetLanguages,
      rawTrackCount: targetLanguages.length + 1,
      note: 'skipped_probe_direct_20_langs',
    }
  } else {
    detection = await detectYouTubeAutoDubLanguages(params.videoId)
    if (detection.checked && detection.isAutoDubbed) {
      targetLanguages = detection.languages
    } else if (detection.checked && !detection.isAutoDubbed) {
      return {
        ok: true,
        skipped: true,
        videoId: params.videoId,
        autoDubDetection: detection,
        languagesTranslated: [],
        reason: 'not_auto_dubbed',
      }
    } else if (!detection.checked && params.requireAutoDub === true) {
      return {
        ok: true,
        skipped: true,
        videoId: params.videoId,
        autoDubDetection: detection,
        languagesTranslated: [],
        reason: `auto_dub_check_unavailable (${detection.note || 'unknown'})`,
      }
    } else {
      targetLanguages = DEFAULT_AUTODUB_LANGUAGES.map((l) => l.code)
    }
  }

  // Load Post metadata if title wasn't passed
  let title = (params.rawTitle || '').trim()
  let description = (params.rawDescription || '').trim()
  let postId = params.postId

  if (!title) {
    const found = await payload.find({
      collection: 'posts',
      where: {
        and: [
          { tenant: { equals: Number(params.tenantId) } },
          { sourceUrl: { contains: params.videoId } },
        ],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    const doc = found.docs[0] as {
      id?: number | string
      title?: string
      meta?: { description?: string }
    } | undefined
    if (doc) {
      title = doc.title || ''
      if (!description && doc.meta?.description) description = doc.meta.description
      postId = postId ?? doc.id
    }
  }

  // Optional Step A: only pull transcript & regenerate chapters if we have NO description yet
  if (params.syncDescription !== false && !description) {
    const fetched = await fetchYouTubeTranscript(params.videoId).catch(() => null)
    if (fetched && fetched.status === 'ok' && fetched.segments.length > 0) {
      const reciprocal = await generateReciprocalVideoMeta({
        title: title || params.videoId,
        description: fetched.description,
        segments: fetched.segments,
        fullText: fetched.fullText,
      }).catch(() => null)
      if (reciprocal?.youtubeDescription) {
        description = reciprocal.youtubeDescription
      }
    }
  }

  if (!title) title = `4K Dashcam Drive (${params.videoId})`
  if (!description) {
    description = `${title}\n\nRide along with Ken & Ty on a relaxing 4K dashcam road trip.`
  }

  const translations = await generateYouTubeLocalizationsViaGemini({
    title,
    description,
    languageCodes: targetLanguages,
  })
  const translatedCodes = Object.keys(translations)

  if (translatedCodes.length === 0) {
    return {
      ok: false,
      videoId: params.videoId,
      autoDubDetection: detection,
      languagesTranslated: [],
      reason: 'gemini_returned_empty_translations',
    }
  }

  const sampleTranslations: Record<string, { title: string }> = {}
  for (const code of translatedCodes.slice(0, 5)) {
    sampleTranslations[code] = { title: translations[code].title }
  }

  if (params.dryRun) {
    return {
      ok: true,
      dryRun: true,
      videoId: params.videoId,
      autoDubDetection: detection,
      languagesTranslated: translatedCodes,
      sampleTranslations,
    }
  }

  const pushRes = await pushYouTubeVideoLocalizations(payload, {
    tenantId: params.tenantId,
    videoId: params.videoId,
    localizations: translations,
    englishDescription: params.syncDescription !== false ? description : undefined,
    defaultLanguage: 'en',
  })

  if (!pushRes.ok) {
    return {
      ok: false,
      videoId: params.videoId,
      autoDubDetection: detection,
      languagesTranslated: translatedCodes,
      sampleTranslations,
      reason: pushRes.reason || 'youtube_localizations_push_failed',
    }
  }

  const today = new Date().toISOString().slice(0, 10)
  const nextDaily = ledger.dailyCountDate === today ? (ledger.dailyCount || 0) + 1 : 1
  ledger.dailyCountDate = today
  ledger.dailyCount = nextDaily
  ledger.lastRunAt = new Date().toISOString()
  ledger.localized[params.videoId] = {
    videoId: params.videoId,
    ...(postId ? { postId } : {}),
    languages: pushRes.languagesWritten || translatedCodes,
    localizedAt: ledger.lastRunAt,
    autoDubDetected: detection.isAutoDubbed,
  }
  await saveYouTubeLocalizationsLedger(payload, params.tenantId, ledger)

  return {
    ok: true,
    videoId: params.videoId,
    autoDubDetection: detection,
    languagesTranslated: pushRes.languagesWritten || translatedCodes,
    sampleTranslations,
  }
}

export interface AutoDubBatchSummary {
  ok: boolean
  dryRun: boolean
  scanned: number
  alreadyLocalized: number
  succeeded: number
  skipped: number
  failed: number
  dailyCountUsed: number
  dailyCap: number
  results: Array<{
    videoId: string
    title: string
    ok: boolean
    skipped?: boolean
    languagesCount: number
    reason?: string
  }>
}

/**
 * Sweeps a tenant's most recent YouTube posts (sorted `-publishedOn`) and pushes
 * 20-language `localizations` for videos that have YouTube auto-dubbing.
 */
export async function runAutoDubLocalizationBatch(
  payload: Payload,
  params: {
    tenantId: number | string
    limit?: number
    scanCap?: number
    requireAutoDub?: boolean
    syncDescription?: boolean
    dryRun?: boolean
    force?: boolean
  },
): Promise<AutoDubBatchSummary> {
  const ledger = await getYouTubeLocalizationsLedger(payload, params.tenantId)
  const dailyCap = 150
  const today = new Date().toISOString().slice(0, 10)
  const usedToday = ledger.dailyCountDate === today ? ledger.dailyCount || 0 : 0
  const quotaLeft = params.dryRun ? 30 : Math.max(0, dailyCap - usedToday)
  const targetUpdates = Math.max(1, Math.min(params.limit ?? 5, quotaLeft || 1))
  const scanCap = Math.max(targetUpdates, Math.min(params.scanCap ?? 40, 100))

  const res = await payload.find({
    collection: 'posts',
    where: {
      and: [
        { tenant: { equals: Number(params.tenantId) } },
        { sourceType: { equals: 'youtube' } },
      ],
    },
    sort: '-publishedOn',
    limit: scanCap,
    depth: 0,
    overrideAccess: true,
  })

  let scanned = 0
  let alreadyLocalized = 0
  let succeeded = 0
  let skipped = 0
  let failed = 0
  const results: AutoDubBatchSummary['results'] = []

  for (const rawDoc of res.docs) {
    if (succeeded >= targetUpdates) break
    const doc = rawDoc as { id: number | string; title?: string; sourceUrl?: string }
    const videoId = extractYouTubeVideoId(doc.sourceUrl)
    if (!videoId) continue
    scanned++

    if (!params.force && ledger.localized[videoId]) {
      alreadyLocalized++
      continue
    }

    const r = await localizeSingleYouTubeVideo(payload, {
      tenantId: params.tenantId,
      videoId,
      rawTitle: doc.title || '',
      postId: doc.id,
      requireAutoDub: params.requireAutoDub,
      syncDescription: params.syncDescription,
      dryRun: Boolean(params.dryRun),
      force: Boolean(params.force),
    })

    if (r.skipped) skipped++
    else if (r.ok) succeeded++
    else failed++

    results.push({
      videoId,
      title: doc.title || '',
      ok: r.ok,
      ...(r.skipped ? { skipped: true } : {}),
      languagesCount: r.languagesTranslated.length,
      ...(r.reason ? { reason: r.reason } : {}),
    })
  }

  const latest = await getYouTubeLocalizationsLedger(payload, params.tenantId)
  const latestUsed = latest.dailyCountDate === today ? latest.dailyCount || 0 : 0

  return {
    ok: failed === 0,
    dryRun: Boolean(params.dryRun),
    scanned,
    alreadyLocalized,
    succeeded,
    skipped,
    failed,
    dailyCountUsed: latestUsed,
    dailyCap,
    results,
  }
}
