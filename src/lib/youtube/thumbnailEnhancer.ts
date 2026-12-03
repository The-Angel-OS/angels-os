/**
 * YouTube Dashcam Thumbnail Enhancer Engine
 *
 * Composites a tenant's approved transparent 1280x720 PNG overlay (e.g., cartoon
 * Ken, Ty, 3 dogs & black 2012 Ford Escape XLT) plus a clean, date-transcribed
 * YouTube title banner onto Dashcam video thumbnails, and pushes the result back
 * to YouTube via `thumbnails.set` (50 quota units/video).
 *
 * Zero Postgres schema migrations: stores overlay config & resumable progress
 * ledger in SettingService (`YouTubeThumbnailEnhancer / config` & `ledger`).
 */
import type { Payload } from 'payload'
import sharp from 'sharp'

import { getJsonSetting, setJsonSetting } from '@/services/SettingService'
import { pushYouTubeVideoThumbnail } from '@/lib/youtube/youtubeOAuth'

const ENTITY = 'YouTubeThumbnailEnhancer'
const ENTITY_ID = 'dashcam'
const SETTING_CONFIG = 'config'
const SETTING_LEDGER = 'ledger'

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

export interface ThumbnailEnhancerConfig {
  overlayMediaId?: number | string
  overlayUrl?: string
  /** Case-insensitive regex applied to Post title (default: `dash\\s*cam`). */
  titleFilterRegex?: string
  /** Exclude posts tagged in `shorts` category or `/shorts/` URLs (default: true). */
  excludeShorts?: boolean
  /** Render transcribed date badge + clean headline banner (default: true). */
  showTitleBanner?: boolean
  /** Daily safety cap (YouTube `thumbnails.set` = 50 units/video; 150 = 7,500 units). */
  maxPerDay?: number
  updatedAt?: string
}

export interface EnhancedVideoRecord {
  videoId: string
  postId?: number | string
  originalThumbnailUrl: string
  headline: string
  dateBadge: string
  enhancedAt: string
  youtubeThumbnailUrl?: string
}

export interface ThumbnailEnhancerLedger {
  processed: Record<string, EnhancedVideoRecord>
  dailyCountDate?: string
  dailyCount?: number
  lastRunAt?: string
}

export interface ParsedDashcamTitle {
  /** Human-readable date/time badge, e.g. "NOV 20, 2026" or "SEP 14, 2026 · 6:35 PM". */
  dateBadge: string
  /** Clean thumbnail headline with raw YYMMDD / HHMM digits stripped. */
  headline: string
}

function format12HourTime(hhmm: string): string | null {
  if (!/^\d{4}$/.test(hhmm)) return null
  const hh = Number(hhmm.slice(0, 2))
  const mm = Number(hhmm.slice(2, 4))
  if (hh > 23 || mm > 59) return null
  const suffix = hh >= 12 ? 'PM' : 'AM'
  const h12 = hh % 12 === 0 ? 12 : hh % 12
  return `${h12}:${String(mm).padStart(2, '0')} ${suffix}`
}

function formatDateFromYmd(year: number, month1: number, day: number): string | null {
  if (month1 < 1 || month1 > 12 || day < 1 || day > 31) return null
  return `${MONTHS[month1 - 1]} ${day}, ${year}`
}

/**
 * Pure parser: converts raw Dashcam titles like
 *   "261120 4K Dashcam Drive to Work down 618 to and from Williston in the Rain"
 *   "260914 1835 1846 4K Dashcam Trip"
 * into a crisp human-readable date/time badge + clean headline without raw date digits.
 */
export function parseDashcamDateAndTitle(
  rawTitle: string,
  fallbackDateIso?: string | null,
): ParsedDashcamTitle {
  let text = (rawTitle || '').trim()
  let datePart: string | null = null
  let timePart: string | null = null

  // 1. Leading YYMMDD (e.g. "261120 ...")
  const yymmddMatch = text.match(/^(\d{2})(\d{2})(\d{2})(?:\s+|$)/)
  if (yymmddMatch) {
    const yy = Number(yymmddMatch[1])
    const mm = Number(yymmddMatch[2])
    const dd = Number(yymmddMatch[3])
    const formatted = formatDateFromYmd(2000 + yy, mm, dd)
    if (formatted) {
      datePart = formatted
      text = text.slice(yymmddMatch[0].length).trim()
    }
  }

  // 2. Leading YYYY-MM-DD or YYYYMMDD if YYMMDD didn't match
  if (!datePart) {
    const isoMatch = text.match(/^(20\d{2})[-_/]?(\d{2})[-_/]?(\d{2})(?:\s+|$)/)
    if (isoMatch) {
      const formatted = formatDateFromYmd(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]))
      if (formatted) {
        datePart = formatted
        text = text.slice(isoMatch[0].length).trim()
      }
    }
  }

  // 3. Optional 4-digit start/end military times immediately following the date (e.g. "1835 1846 ")
  const timeRangeMatch = text.match(/^(\d{4})(?:\s*[-–]?\s*(\d{4}))?(?:\s+|$)/)
  if (timeRangeMatch) {
    const startFmt = format12HourTime(timeRangeMatch[1])
    if (startFmt) {
      timePart = startFmt
      text = text.slice(timeRangeMatch[0].length).trim()
    }
  }

  // 4. Fallback date from Post publishedOn if title had no date prefix
  if (!datePart && fallbackDateIso) {
    const d = new Date(fallbackDateIso)
    if (Number.isFinite(d.getTime())) {
      datePart = formatDateFromYmd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
    }
  }

  // 5. Clean redundant technical prefixes ("4K Dashcam", "Dashcam", leading separators)
  let headline = text
    .replace(/^[-–—:|•\s]+/, '')
    .replace(/\b4k\s+dash\s*cam\b/gi, '')
    .replace(/\bdash\s*cam\b/gi, '')
    .replace(/\b4k\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[-–—:|•\s]+|[-–—:|•\s]+$/g, '')
    .trim()

  // If stripping left only generic single-word filler like "Trip" or empty string, give a crisp default
  if (!headline || /^(trip|drive|driving|video|clip|road)$/i.test(headline)) {
    headline = headline && /^drive|driving$/i.test(headline) ? '4K DASHCAM DRIVE' : '4K DASHCAM ROAD TRIP'
  }

  // Cap headline length cleanly at ~48 chars for punchy YouTube thumbnail readability
  if (headline.length > 52) {
    const cut = headline.slice(0, 50)
    const lastSpace = cut.lastIndexOf(' ')
    headline = (lastSpace > 24 ? cut.slice(0, lastSpace) : cut).trim() + '…'
  }

  const dateBadge = [datePart, timePart].filter(Boolean).join(' · ') || '4K DASHCAM'

  return {
    dateBadge,
    headline: headline.toUpperCase(),
  }
}

export function extractYouTubeVideoId(urlOrId: string | null | undefined): string | null {
  if (!urlOrId) return null
  const trimmed = urlOrId.trim()
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed
  try {
    const u = new URL(trimmed)
    if (u.hostname.includes('youtu.be')) {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0]
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null
    }
    const v = u.searchParams.get('v')
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v
    const m = u.pathname.match(/\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})/)
    if (m) return m[1]
  } catch {
    // ignore
  }
  return null
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function wrapHeadlineLines(headline: string, maxCharsPerLine = 26, maxLines = 2): string[] {
  const words = headline.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const candidate = cur ? `${cur} ${w}` : w
    if (candidate.length <= maxCharsPerLine || !cur) {
      cur = candidate
    } else {
      lines.push(cur)
      cur = w
      if (lines.length === maxLines - 1) break
    }
  }
  if (cur && lines.length < maxLines) {
    // Append any remaining words cleanly to the last line if we broke early
    const usedCount = lines.join(' ').split(/\s+/).filter(Boolean).length
    const rest = words.slice(usedCount).join(' ')
    const finalLine = rest.length > maxCharsPerLine + 4 ? `${rest.slice(0, maxCharsPerLine + 1).trim()}…` : rest
    lines.push(finalLine)
  }
  return lines.slice(0, maxLines)
}

/**
 * Generates a 1280x720 transparent SVG containing a subtle top dark gradient scrim,
 * an amber/gold transcribed date pill, and bold white-with-dark-stroke headline text
 * positioned in the upper region (completely clear of the bottom-left Crew Sticker
 * and bottom-right YouTube timestamp).
 */
export function buildTitleBannerSvg(headline: string, dateBadge: string): Buffer {
  const lines = wrapHeadlineLines(headline, 26, 2)
  const fontSize = lines.length === 1 && lines[0].length <= 20 ? 58 : 48
  const lineHeight = Math.round(fontSize * 1.16)
  const safeBadge = escapeXml(dateBadge.toUpperCase())
  const badgeWidth = Math.max(190, Math.min(480, Math.round(dateBadge.length * 14.5 + 44)))

  const textEls = lines
    .map((line, idx) => {
      const y = 132 + idx * lineHeight
      const safe = escapeXml(line)
      return `
        <text x="42" y="${y}" font-family="DejaVu Sans, Liberation Sans, Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="900" fill="#000000" stroke="#000000" stroke-width="11" stroke-linejoin="round" opacity="0.88">${safe}</text>
        <text x="42" y="${y}" font-family="DejaVu Sans, Liberation Sans, Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="900" fill="#FFFFFF">${safe}</text>
      `
    })
    .join('\n')

  const svg = `
    <svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="topScrim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.72"/>
          <stop offset="65%" stop-color="#000000" stop-opacity="0.32"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="1280" height="275" fill="url(#topScrim)"/>
      <rect x="40" y="28" width="${badgeWidth}" height="42" rx="8" fill="#F59E0B" stroke="#111827" stroke-width="3"/>
      <text x="${40 + Math.round(badgeWidth / 2)}" y="56" font-family="DejaVu Sans, Liberation Sans, Arial, Helvetica, sans-serif" font-size="22" font-weight="800" fill="#111827" text-anchor="middle">${safeBadge}</text>
      ${textEls}
    </svg>
  `
  return Buffer.from(svg)
}

/**
 * Fetches the highest-resolution available thumbnail from YouTube's public CDN.
 */
export async function fetchBestYouTubeThumbnail(
  videoId: string,
): Promise<{ buffer: Buffer; url: string }> {
  const candidates = [
    `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  ]
  for (const url of candidates) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(12_000) })
      if (!res.ok) continue
      const arr = await res.arrayBuffer()
      const buf = Buffer.from(arr)
      // YouTube returns a 120x90 grey placeholder (~1 KB) for missing maxresdefault
      if (buf.length > 5_000) {
        return { buffer: buf, url }
      }
    } catch {
      // try next resolution
    }
  }
  throw new Error(`Could not fetch YouTube thumbnail for video ${videoId}`)
}

/**
 * Composites the base thumbnail (resized/cropped to 1280x720), optional title banner SVG,
 * and the transparent 1280x720 PNG crew overlay into a < 1.9 MB JPEG ready for `thumbnails.set`.
 */
export async function compositeDashcamThumbnail(params: {
  baseImage: Buffer
  overlayImage: Buffer
  headline?: string
  dateBadge?: string
  showTitleBanner?: boolean
}): Promise<Buffer> {
  const overlay1280 = await sharp(params.overlayImage)
    .resize(1280, 720, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()

  const layers: sharp.OverlayOptions[] = []
  if (params.showTitleBanner !== false && params.headline) {
    layers.push({
      input: buildTitleBannerSvg(params.headline, params.dateBadge || '4K DASHCAM'),
      top: 0,
      left: 0,
    })
  }
  layers.push({ input: overlay1280, top: 0, left: 0 })

  const basePipeline = sharp(params.baseImage)
    .resize(1280, 720, { fit: 'cover', position: 'centre' })
    .modulate({ saturation: 1.08 })
    .composite(layers)

  // Ensure strictly under YouTube's 2 MB limit (target <= 1.85 MB)
  for (const quality of [88, 80, 72]) {
    const out = await basePipeline.clone().jpeg({ quality, mozjpeg: true }).toBuffer()
    if (out.length <= 1_900_000) return out
  }
  return basePipeline.jpeg({ quality: 64 }).toBuffer()
}

export async function getThumbnailEnhancerConfig(
  payload: Payload,
  tenantId: number | string,
): Promise<ThumbnailEnhancerConfig> {
  const cfg = await getJsonSetting<ThumbnailEnhancerConfig>(
    payload,
    { entityName: ENTITY, entityId: ENTITY_ID, tenantId: Number(tenantId) },
    SETTING_CONFIG,
  ).catch(() => null)
  return {
    titleFilterRegex: 'dash\\s*cam',
    excludeShorts: true,
    showTitleBanner: true,
    maxPerDay: 150,
    ...(cfg || {}),
  }
}

export async function saveThumbnailEnhancerConfig(
  payload: Payload,
  tenantId: number | string,
  patch: Partial<ThumbnailEnhancerConfig>,
): Promise<ThumbnailEnhancerConfig> {
  const current = await getThumbnailEnhancerConfig(payload, tenantId)
  const next: ThumbnailEnhancerConfig = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  }
  await setJsonSetting(
    payload,
    { entityName: ENTITY, entityId: ENTITY_ID, tenantId: Number(tenantId) },
    SETTING_CONFIG,
    next,
    { isPrivate: false },
  )
  return next
}

export async function getThumbnailEnhancerLedger(
  payload: Payload,
  tenantId: number | string,
): Promise<ThumbnailEnhancerLedger> {
  const ledger = await getJsonSetting<ThumbnailEnhancerLedger>(
    payload,
    { entityName: ENTITY, entityId: ENTITY_ID, tenantId: Number(tenantId) },
    SETTING_LEDGER,
  ).catch(() => null)
  return {
    processed: {},
    ...(ledger || {}),
  }
}

async function saveThumbnailEnhancerLedger(
  payload: Payload,
  tenantId: number | string,
  ledger: ThumbnailEnhancerLedger,
): Promise<void> {
  await setJsonSetting(
    payload,
    { entityName: ENTITY, entityId: ENTITY_ID, tenantId: Number(tenantId) },
    SETTING_LEDGER,
    ledger,
    { isPrivate: false },
  )
}

async function loadOverlayBuffer(payload: Payload, cfg: ThumbnailEnhancerConfig): Promise<Buffer> {
  let url = cfg.overlayUrl
  if (!url && cfg.overlayMediaId) {
    const media = (await payload.findByID({
      collection: 'media',
      id: cfg.overlayMediaId,
      depth: 0,
      overrideAccess: true,
    }).catch(() => null)) as { url?: string } | null
    url = media?.url
  }
  if (!url) {
    throw new Error('No overlay PNG configured. Set overlayUrl or overlayMediaId first.')
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) {
    throw new Error(`Failed to fetch overlay PNG (${res.status}) from ${url}`)
  }
  return Buffer.from(await res.arrayBuffer())
}

export interface EnhanceSingleResult {
  ok: boolean
  skipped?: boolean
  dryRun?: boolean
  videoId: string
  headline: string
  dateBadge: string
  originalThumbnailUrl?: string
  youtubeThumbnailUrl?: string
  bytes?: number
  previewBase64?: string
  reason?: string
}

export async function enhanceSingleVideoThumbnail(
  payload: Payload,
  params: {
    tenantId: number | string
    videoId: string
    rawTitle?: string
    publishedOn?: string | null
    postId?: number | string
    titleOverride?: string
    dateBadgeOverride?: string
    dryRun?: boolean
    force?: boolean
    includePreviewBase64?: boolean
  },
): Promise<EnhanceSingleResult> {
  const cfg = await getThumbnailEnhancerConfig(payload, params.tenantId)
  const ledger = await getThumbnailEnhancerLedger(payload, params.tenantId)

  if (!params.force && !params.dryRun && ledger.processed[params.videoId]) {
    const prev = ledger.processed[params.videoId]
    return {
      ok: true,
      skipped: true,
      videoId: params.videoId,
      headline: prev.headline,
      dateBadge: prev.dateBadge,
      originalThumbnailUrl: prev.originalThumbnailUrl,
      youtubeThumbnailUrl: prev.youtubeThumbnailUrl,
      reason: 'already_enhanced',
    }
  }

  // Look up post title/publishedOn if not provided
  let rawTitle = params.rawTitle || ''
  let publishedOn = params.publishedOn || null
  let postId = params.postId

  if (!rawTitle) {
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
    const doc = found.docs[0] as { id?: number | string; title?: string; publishedOn?: string } | undefined
    if (doc) {
      rawTitle = doc.title || ''
      publishedOn = doc.publishedOn || publishedOn
      postId = postId ?? doc.id
    }
  }

  const parsed = parseDashcamDateAndTitle(rawTitle, publishedOn)
  const headline = (params.titleOverride?.trim() || parsed.headline).toUpperCase()
  const dateBadge = params.dateBadgeOverride?.trim() || parsed.dateBadge

  const [overlayImage, thumb] = await Promise.all([
    loadOverlayBuffer(payload, cfg),
    fetchBestYouTubeThumbnail(params.videoId),
  ])

  const compositeBuf = await compositeDashcamThumbnail({
    baseImage: thumb.buffer,
    overlayImage,
    headline,
    dateBadge,
    showTitleBanner: cfg.showTitleBanner !== false,
  })

  if (params.dryRun) {
    return {
      ok: true,
      dryRun: true,
      videoId: params.videoId,
      headline,
      dateBadge,
      originalThumbnailUrl: thumb.url,
      bytes: compositeBuf.length,
      ...(params.includePreviewBase64
        ? { previewBase64: `data:image/jpeg;base64,${compositeBuf.toString('base64')}` }
        : {}),
    }
  }

  const pushRes = await pushYouTubeVideoThumbnail(payload, {
    tenantId: params.tenantId,
    videoId: params.videoId,
    imageBuffer: compositeBuf,
    mimeType: 'image/jpeg',
  })

  if (!pushRes.ok) {
    return {
      ok: false,
      videoId: params.videoId,
      headline,
      dateBadge,
      originalThumbnailUrl: thumb.url,
      bytes: compositeBuf.length,
      reason: pushRes.reason || 'youtube_upload_failed',
    }
  }

  const today = new Date().toISOString().slice(0, 10)
  const nextDaily = ledger.dailyCountDate === today ? (ledger.dailyCount || 0) + 1 : 1
  ledger.dailyCountDate = today
  ledger.dailyCount = nextDaily
  ledger.lastRunAt = new Date().toISOString()
  ledger.processed[params.videoId] = {
    videoId: params.videoId,
    ...(postId ? { postId } : {}),
    originalThumbnailUrl: thumb.url,
    headline,
    dateBadge,
    enhancedAt: ledger.lastRunAt,
    ...(pushRes.thumbnailUrl ? { youtubeThumbnailUrl: pushRes.thumbnailUrl } : {}),
  }
  await saveThumbnailEnhancerLedger(payload, params.tenantId, ledger)

  return {
    ok: true,
    videoId: params.videoId,
    headline,
    dateBadge,
    originalThumbnailUrl: thumb.url,
    youtubeThumbnailUrl: pushRes.thumbnailUrl,
    bytes: compositeBuf.length,
  }
}

export interface DashcamBatchSummary {
  ok: boolean
  dryRun: boolean
  matchedTotal: number
  alreadyEnhanced: number
  remainingBeforeRun: number
  attempted: number
  succeeded: number
  failed: number
  dailyCountUsed: number
  dailyCap: number
  results: Array<{
    videoId: string
    title: string
    headline: string
    dateBadge: string
    ok: boolean
    reason?: string
  }>
}

/**
 * Recursively sweeps matching Dashcam posts for a tenant in quota-safe batches
 * (skipping Shorts and any videoId already recorded in SettingService).
 */
export async function runDashcamThumbnailBatch(
  payload: Payload,
  params: {
    tenantId: number | string
    limit?: number
    dryRun?: boolean
    force?: boolean
  },
): Promise<DashcamBatchSummary> {
  const cfg = await getThumbnailEnhancerConfig(payload, params.tenantId)
  const ledger = await getThumbnailEnhancerLedger(payload, params.tenantId)
  const filterRe = new RegExp(cfg.titleFilterRegex || 'dash\\s*cam', 'i')
  const dailyCap = Math.max(1, Math.min(180, cfg.maxPerDay || 150))
  const today = new Date().toISOString().slice(0, 10)
  const usedToday = ledger.dailyCountDate === today ? ledger.dailyCount || 0 : 0
  const quotaLeft = params.dryRun ? 50 : Math.max(0, dailyCap - usedToday)
  const batchLimit = Math.max(1, Math.min(params.limit ?? 10, quotaLeft || 1))

  // Resolve Shorts category ID if excludeShorts is active
  let shortsCategoryId: number | string | null = null
  if (cfg.excludeShorts !== false) {
    const catRes = await payload.find({
      collection: 'categories',
      where: {
        and: [
          { tenant: { equals: Number(params.tenantId) } },
          { slug: { equals: 'shorts' } },
        ],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    shortsCategoryId = catRes.docs[0]?.id ?? null
  }

  // Page through tenant YouTube posts
  const matched: Array<{ id: number | string; title: string; videoId: string; publishedOn?: string | null }> = []
  let page = 1
  while (page <= 30) {
    const res = await payload.find({
      collection: 'posts',
      where: {
        and: [
          { tenant: { equals: Number(params.tenantId) } },
          { sourceType: { equals: 'youtube' } },
        ],
      },
      sort: '-publishedOn',
      limit: 100,
      page,
      depth: 0,
      overrideAccess: true,
    })
    for (const rawDoc of res.docs) {
      const doc = rawDoc as {
        id: number | string
        title?: string
        sourceUrl?: string
        publishedOn?: string | null
        categories?: Array<number | string | { id: number | string }>
      }
      const title = doc.title || ''
      if (!filterRe.test(title)) continue
      if (cfg.excludeShorts !== false) {
        if (doc.sourceUrl?.includes('/shorts/')) continue
        if (shortsCategoryId && Array.isArray(doc.categories)) {
          const catIds = doc.categories.map((c) => (typeof c === 'object' && c ? String(c.id) : String(c)))
          if (catIds.includes(String(shortsCategoryId))) continue
        }
      }
      const videoId = extractYouTubeVideoId(doc.sourceUrl)
      if (!videoId) continue
      matched.push({ id: doc.id, title, videoId, publishedOn: doc.publishedOn })
    }
    if (!res.hasNextPage) break
    page++
  }

  const alreadyEnhanced = matched.filter((m) => Boolean(ledger.processed[m.videoId])).length
  const pending = params.force ? matched : matched.filter((m) => !ledger.processed[m.videoId])

  const results: DashcamBatchSummary['results'] = []
  let succeeded = 0
  let failed = 0

  if (!params.dryRun && quotaLeft <= 0) {
    return {
      ok: true,
      dryRun: false,
      matchedTotal: matched.length,
      alreadyEnhanced,
      remainingBeforeRun: pending.length,
      attempted: 0,
      succeeded: 0,
      failed: 0,
      dailyCountUsed: usedToday,
      dailyCap,
      results: [],
    }
  }

  const slice = pending.slice(0, batchLimit)
  for (const item of slice) {
    try {
      const r = await enhanceSingleVideoThumbnail(payload, {
        tenantId: params.tenantId,
        videoId: item.videoId,
        rawTitle: item.title,
        publishedOn: item.publishedOn,
        postId: item.id,
        dryRun: Boolean(params.dryRun),
        force: Boolean(params.force),
      })
      if (r.ok) succeeded++
      else failed++
      results.push({
        videoId: item.videoId,
        title: item.title,
        headline: r.headline,
        dateBadge: r.dateBadge,
        ok: r.ok,
        ...(r.reason ? { reason: r.reason } : {}),
      })
    } catch (err) {
      failed++
      results.push({
        videoId: item.videoId,
        title: item.title,
        headline: '',
        dateBadge: '',
        ok: false,
        reason: err instanceof Error ? err.message : String(err),
      })
    }
  }

  const latestLedger = await getThumbnailEnhancerLedger(payload, params.tenantId)
  const latestUsed = latestLedger.dailyCountDate === today ? latestLedger.dailyCount || 0 : 0

  return {
    ok: failed === 0,
    dryRun: Boolean(params.dryRun),
    matchedTotal: matched.length,
    alreadyEnhanced,
    remainingBeforeRun: pending.length,
    attempted: slice.length,
    succeeded,
    failed,
    dailyCountUsed: latestUsed,
    dailyCap,
    results,
  }
}
