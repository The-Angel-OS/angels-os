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
  /** Optional detected vibe/radio pill (e.g. "SXM CHILL CH 55", "SLEEP & RELAX"). */
  vibeTag?: string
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

  // 5. Detect radio / sleep / mood vibe tags (e.g. "SXM Chill Ch 55", "Sleep & Relax")
  let vibeTag: string | undefined
  if (/\bsxm\s*chill\b|\bch(?:annel)?\.?\s*55\b/i.test(text)) {
    vibeTag = /\bsleep|nap|relax|calming|quiet\b/i.test(text)
      ? 'SXM CHILL CH 55 · SLEEP & RELAX'
      : 'SXM CHILL CH 55'
  } else if (/\bsleep\b|\bnap\b|\brelax(?:ing)?\b|\bcalming\b|\bquiet\s+drive\b/i.test(text)) {
    vibeTag = 'QUIET DRIVE · SLEEP & RELAX'
  }

  // 6. Clean redundant technical prefixes ("4K Dashcam", "Dashcam", leading separators)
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

  // Cap headline length cleanly at ~52 chars for punchy YouTube thumbnail readability
  if (headline.length > 52) {
    const cut = headline.slice(0, 50)
    const lastSpace = cut.lastIndexOf(' ')
    headline = (lastSpace > 24 ? cut.slice(0, lastSpace) : cut).trim() + '…'
  }

  const dateBadge = [datePart, timePart].filter(Boolean).join(' · ') || '4K DASHCAM'

  return {
    dateBadge,
    headline: headline.toUpperCase(),
    ...(vibeTag ? { vibeTag } : {}),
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

/**
 * Pure vector stroke glyphs on a 0..10 x 0..14 grid (A-Z, 0-9, punctuation).
 * Renders crisp, bold YouTube-style sans-serif lettering using pure SVG `<path>`
 * elements — ZERO `<text>` tags, so `sharp`/`librsvg` never touches Fontconfig
 * or system fonts on minimal Linux containers (Railway/Alpine).
 */
const VECTOR_GLYPHS: Record<string, { w: number; d: string }> = {
  A: { w: 10, d: 'M1 14 L5 0 L9 14 M2.4 9.5 L7.6 9.5' },
  B: { w: 9.5, d: 'M1.5 14 L1.5 0 L6 0 C8.2 0 8.5 2 8.5 3.4 C8.5 5 7.5 6.6 5.8 6.8 L1.5 6.8 M5.8 6.8 C8.2 7 9 8.6 9 10.6 C9 12.6 8 14 5.8 14 L1.5 14' },
  C: { w: 9.5, d: 'M8.8 3 C8 1 6.5 0 4.8 0 C2 0 1 2.8 1 7 C1 11.2 2 14 4.8 14 C6.5 14 8 13 8.8 11' },
  D: { w: 9.5, d: 'M1.5 14 L1.5 0 L5 0 C8 0 9 2.6 9 7 C9 11.4 8 14 5 14 Z' },
  E: { w: 8.5, d: 'M8 0 L1.5 0 L1.5 14 L8 14 M1.5 6.8 L6.8 6.8' },
  F: { w: 8.2, d: 'M8 0 L1.5 0 L1.5 14 M1.5 6.8 L6.6 6.8' },
  G: { w: 9.8, d: 'M8.8 3 C8 1 6.6 0 4.8 0 C2 0 1 2.8 1 7 C1 11.2 2 14 5 14 C7.2 14 8.8 12.6 8.8 10.2 L8.8 7.6 L5.2 7.6' },
  H: { w: 9.5, d: 'M1.5 0 L1.5 14 M8.5 0 L8.5 14 M1.5 6.8 L8.5 6.8' },
  I: { w: 4.5, d: 'M2.2 0 L2.2 14' },
  J: { w: 8.2, d: 'M7 0 L7 10.2 C7 12.6 5.6 14 3.6 14 C2 14 1 13 0.8 11.5' },
  K: { w: 9.5, d: 'M1.5 0 L1.5 14 M8.5 0 L2 7.2 L8.8 14' },
  L: { w: 8, d: 'M1.5 0 L1.5 14 L7.8 14' },
  M: { w: 11.5, d: 'M1.5 14 L1.5 0 L5.8 9.2 L10 0 L10 14' },
  N: { w: 9.8, d: 'M1.5 14 L1.5 0 L8.5 14 L8.5 0' },
  O: { w: 10, d: 'M5 0 C2 0 1 2.8 1 7 C1 11.2 2 14 5 14 C8 14 9 11.2 9 7 C9 2.8 8 0 5 0 Z' },
  P: { w: 9, d: 'M1.5 14 L1.5 0 L5.6 0 C8 0 8.8 1.6 8.8 3.8 C8.8 6 8 7.6 5.6 7.6 L1.5 7.6' },
  Q: { w: 10, d: 'M5 0 C2 0 1 2.8 1 7 C1 11.2 2 14 5 14 C8 14 9 11.2 9 7 C9 2.8 8 0 5 0 Z M6.2 10.5 L9.4 14.5' },
  R: { w: 9.5, d: 'M1.5 14 L1.5 0 L5.6 0 C8 0 8.8 1.6 8.8 3.7 C8.8 5.8 7.8 7.3 5.6 7.4 L1.5 7.4 M5.5 7.4 L8.8 14' },
  S: { w: 9.2, d: 'M8.2 2.4 C7.4 0.7 6 0 4.4 0 C2.2 0 1.2 1.4 1.2 3.2 C1.2 5.2 2.4 6.1 4.8 6.8 C7.4 7.6 8.6 8.6 8.6 10.6 C8.6 12.8 7 14 4.5 14 C2.4 14 1.2 13 0.8 11.2' },
  T: { w: 9.2, d: 'M0.6 0 L8.6 0 M4.6 0 L4.6 14' },
  U: { w: 9.6, d: 'M1.5 0 L1.5 9.8 C1.5 12.6 2.8 14 4.8 14 C6.8 14 8.2 12.6 8.2 9.8 L8.2 0' },
  V: { w: 9.8, d: 'M1 0 L4.9 14 L8.8 0' },
  W: { w: 12.5, d: 'M1 0 L3.4 14 L6.2 4.6 L9 14 L11.4 0' },
  X: { w: 9.5, d: 'M1.2 0 L8.4 14 M8.4 0 L1.2 14' },
  Y: { w: 9.6, d: 'M1 0 L4.8 7 L8.6 0 M4.8 7 L4.8 14' },
  Z: { w: 9, d: 'M1 0 L8.2 0 L1 14 L8.2 14' },
  '0': { w: 9.2, d: 'M4.6 0 C2 0 1.2 2.8 1.2 7 C1.2 11.2 2 14 4.6 14 C7.2 14 8 11.2 8 7 C8 2.8 7.2 0 4.6 0 Z' },
  '1': { w: 6.5, d: 'M1.6 2.4 L4.2 0 L4.2 14 M1.4 14 L6.4 14' },
  '2': { w: 9, d: 'M1.2 3.2 C1.4 1.2 2.8 0 4.8 0 C7 0 8.2 1.4 8.2 3.4 C8.2 5.4 7 6.8 4.4 9 L1.2 14 L8.4 14' },
  '3': { w: 9, d: 'M1.4 2 C2.2 0.6 3.4 0 4.8 0 C7 0 8.2 1.4 8.2 3.3 C8.2 5.2 6.8 6.5 4.4 6.6 C7 6.8 8.4 8.2 8.4 10.4 C8.4 12.6 7 14 4.6 14 C2.8 14 1.6 13.2 1 11.8' },
  '4': { w: 9.4, d: 'M6.8 14 L6.8 0 L1 9.6 L8.6 9.6' },
  '5': { w: 9, d: 'M7.8 0 L1.8 0 L1.4 6.2 C2.4 5.4 3.6 5 4.8 5 C7.2 5 8.4 6.8 8.4 9.4 C8.4 12.2 7 14 4.4 14 C2.6 14 1.4 13.1 0.9 11.6' },
  '6': { w: 9.2, d: 'M7.8 2 C7 0.6 5.8 0 4.6 0 C2 0 1.2 3 1.2 7.4 C1.2 11.8 2.2 14 4.8 14 C7.2 14 8.4 12.2 8.4 9.8 C8.4 7.2 7.2 5.6 4.8 5.6 C2.8 5.6 1.6 6.8 1.2 8.4' },
  '7': { w: 8.8, d: 'M1 0 L8.2 0 L3.4 14' },
  '8': { w: 9.2, d: 'M4.6 6.6 C2.4 6.6 1.4 5.2 1.4 3.3 C1.4 1.3 2.6 0 4.6 0 C6.6 0 7.8 1.3 7.8 3.3 C7.8 5.2 6.8 6.6 4.6 6.6 Z M4.6 6.6 C2 6.6 1 8.2 1 10.4 C1 12.6 2.4 14 4.6 14 C6.8 14 8.2 12.6 8.2 10.4 C8.2 8.2 7.2 6.6 4.6 6.6 Z' },
  '9': { w: 9.2, d: 'M1.4 12 C2.2 13.4 3.4 14 4.6 14 C7.2 14 8 11 8 6.6 C8 2.2 7 0 4.4 0 C2 0 1 1.8 1 4.2 C1 6.8 2 8.4 4.4 8.4 C6.4 8.4 7.6 7.2 8 5.6' },
  ' ': { w: 5.2, d: '' },
  '-': { w: 6.5, d: 'M1 7.2 L5.5 7.2' },
  ':': { w: 4, d: 'M2 4 L2 4.6 M2 10.4 L2 11' },
  ',': { w: 4.2, d: 'M2.2 11.8 L1.4 15' },
  '.': { w: 3.8, d: 'M1.9 13.2 L1.9 13.8' },
  '·': { w: 5.5, d: 'M2.7 6.8 L2.7 7.4' },
  "'": { w: 3.5, d: 'M1.8 0.5 L1.4 4' },
  '!': { w: 4.2, d: 'M2.1 0 L2.1 9.5 M2.1 13.2 L2.1 13.8' },
  '?': { w: 8.6, d: 'M1.4 3 C1.8 1 3 0 4.8 0 C6.8 0 8 1.3 8 3.2 C8 5 6.8 6 5.2 7 C4.4 7.5 4.2 8.4 4.2 9.6 M4.2 13.2 L4.2 13.8' },
  '/': { w: 7.5, d: 'M6.6 0 L1 14' },
  '&': { w: 10, d: 'M8.5 13.5 L2.2 5 C1.4 3.8 1.4 1.8 2.8 0.8 C4.2 -0.2 6 0.6 6 2.4 C6 4 4.8 5 3.4 6.2 C1.4 7.8 0.8 9.2 0.8 11 C0.8 13 2.4 14 4.4 14 C6.4 14 7.8 12.6 8.8 10' },
  '…': { w: 9, d: 'M1.5 13.2 L1.5 13.8 M4.5 13.2 L4.5 13.8 M7.5 13.2 L7.5 13.8' },
}

function measureVectorTextWidth(text: string, scale: number, tracking = 2.0): number {
  const upper = text.toUpperCase()
  let total = 0
  for (let i = 0; i < upper.length; i++) {
    const g = VECTOR_GLYPHS[upper[i]] || VECTOR_GLYPHS[' ']
    total += (g.w + (i < upper.length - 1 ? tracking : 0)) * scale
  }
  return total
}

function renderVectorTextPaths(
  text: string,
  x: number,
  yTop: number,
  scale: number,
  strokeColor: string,
  strokeWidth: number,
  tracking = 2.0,
): string {
  const upper = text.toUpperCase()
  let cursor = x
  const parts: string[] = []
  for (const ch of upper) {
    const g = VECTOR_GLYPHS[ch] || VECTOR_GLYPHS[' ']
    if (g.d) {
      parts.push(
        `<g transform="translate(${cursor.toFixed(1)},${yTop.toFixed(1)}) scale(${scale.toFixed(3)})"><path d="${g.d}" fill="none" stroke="${strokeColor}" stroke-width="${(strokeWidth / scale).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/></g>`,
      )
    }
    cursor += (g.w + tracking) * scale
  }
  return parts.join('')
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
    const usedCount = lines.join(' ').split(/\s+/).filter(Boolean).length
    const rest = words.slice(usedCount).join(' ')
    const finalLine = rest.length > maxCharsPerLine + 4 ? `${rest.slice(0, maxCharsPerLine + 1).trim()}…` : rest
    lines.push(finalLine)
  }
  return lines.slice(0, maxLines)
}

/**
 * Generates a 1280x720 transparent SVG with optimal YouTube hierarchy:
 *   1. Bold friendly headline prominently at the TOP (1-2 lines, pure vector `<path>`)
 *   2. Derived Date/Time pill directly BELOW the headline (amber/gold)
 *   3. Optional Vibe/Radio pill right beside the date pill (cool indigo/cyan, e.g. "SXM CHILL CH 55")
 * Zero `<text>` tags -> zero Fontconfig dependency on Railway Linux.
 */
export function buildTitleBannerSvg(
  headline: string,
  dateBadge: string,
  vibeTag?: string,
): Buffer {
  const lines = wrapHeadlineLines(headline, 26, 2)
  const headlineScale = lines.length === 1 && lines[0].length <= 20 ? 3.6 : 2.95
  const lineHeight = Math.round(headlineScale * 14 * 1.44)

  const headlineTop = 34
  const headlineEls = lines
    .map((line, idx) => {
      const yTop = headlineTop + idx * lineHeight
      const outerStroke = Math.round(headlineScale * 5.2)
      const innerStroke = Math.round(headlineScale * 2.4)
      const shadow = renderVectorTextPaths(line, 44, yTop + 3, headlineScale, '#000000', outerStroke, 2.3)
      const fill = renderVectorTextPaths(line, 42, yTop, headlineScale, '#FFFFFF', innerStroke, 2.3)
      return `${shadow}\n${fill}`
    })
    .join('\n')

  // Place derived date/time pill + optional vibe pill cleanly BELOW the friendly title
  const pillsTop = headlineTop + lines.length * lineHeight + 10
  const badgeScale = 1.4
  const badgeText = dateBadge.toUpperCase()
  const badgeTextW = measureVectorTextWidth(badgeText, badgeScale, 2.1)
  const badgeWidth = Math.max(170, Math.min(480, Math.round(badgeTextW + 40)))
  const badgeTextX = 40 + (badgeWidth - badgeTextW) / 2
  const badgePath = renderVectorTextPaths(badgeText, badgeTextX, pillsTop + 11, badgeScale, '#111827', 3.2, 2.1)

  let vibeSvg = ''
  if (vibeTag && vibeTag.trim()) {
    const vibeText = vibeTag.trim().toUpperCase().slice(0, 34)
    const vibeTextW = measureVectorTextWidth(vibeText, badgeScale, 2.0)
    const vibeX = 40 + badgeWidth + 14
    const maxVibeW = Math.max(120, 1240 - vibeX)
    const vibeWidth = Math.min(maxVibeW, Math.max(160, Math.round(vibeTextW + 40)))
    const vibeTextX = vibeX + (vibeWidth - Math.min(vibeTextW, vibeWidth - 24)) / 2
    const vibePath = renderVectorTextPaths(vibeText, vibeTextX, pillsTop + 11, badgeScale, '#E0F2FE', 3.0, 2.0)
    vibeSvg = `
      <rect x="${vibeX}" y="${pillsTop}" width="${vibeWidth}" height="42" rx="9" fill="#0F172A" fill-opacity="0.92" stroke="#38BDF8" stroke-width="3"/>
      ${vibePath}
    `
  }

  const scrimHeight = Math.min(310, pillsTop + 92)

  const svg = `
    <svg width="1280" height="720" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="topScrim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.76"/>
          <stop offset="68%" stop-color="#000000" stop-opacity="0.34"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="1280" height="${scrimHeight}" fill="url(#topScrim)"/>
      ${headlineEls}
      <rect x="40" y="${pillsTop}" width="${badgeWidth}" height="42" rx="9" fill="#F59E0B" stroke="#111827" stroke-width="3.2"/>
      ${badgePath}
      ${vibeSvg}
    </svg>
  `
  return Buffer.from(svg)
}

export type ThumbnailFrameSource = 'auto' | 'frame1' | 'frame2' | 'frame3'

/**
 * Fetches the highest-resolution available thumbnail from YouTube's public CDN.
 * When `avoidCustomThumbnail` is true (re-enhancing an already-updated video) or a
 * specific frame (`frame1`..`frame3`) is chosen, fetches YouTube's permanent raw
 * auto-generated video snapshot so overlays are NEVER double-stamped.
 */
export async function fetchBestYouTubeThumbnail(
  videoId: string,
  opts?: { frameSource?: ThumbnailFrameSource; avoidCustomThumbnail?: boolean },
): Promise<{ buffer: Buffer; url: string }> {
  const source = opts?.frameSource || 'auto'
  let candidates: string[]

  if (source === 'frame1') {
    candidates = [
      `https://i.ytimg.com/vi/${videoId}/sd1.jpg`,
      `https://i.ytimg.com/vi/${videoId}/hq1.jpg`,
      `https://i.ytimg.com/vi/${videoId}/1.jpg`,
    ]
  } else if (source === 'frame2') {
    candidates = [
      `https://i.ytimg.com/vi/${videoId}/sd2.jpg`,
      `https://i.ytimg.com/vi/${videoId}/hq2.jpg`,
      `https://i.ytimg.com/vi/${videoId}/2.jpg`,
    ]
  } else if (source === 'frame3') {
    candidates = [
      `https://i.ytimg.com/vi/${videoId}/sd3.jpg`,
      `https://i.ytimg.com/vi/${videoId}/hq3.jpg`,
      `https://i.ytimg.com/vi/${videoId}/3.jpg`,
    ]
  } else if (opts?.avoidCustomThumbnail) {
    // Re-enhancing an already-custom video: prefer clean un-overlaid YT auto-frames
    candidates = [
      `https://i.ytimg.com/vi/${videoId}/sd2.jpg`,
      `https://i.ytimg.com/vi/${videoId}/hq2.jpg`,
      `https://i.ytimg.com/vi/${videoId}/sd1.jpg`,
      `https://i.ytimg.com/vi/${videoId}/hq1.jpg`,
      `https://i.ytimg.com/vi/${videoId}/hq3.jpg`,
    ]
  } else {
    candidates = [
      `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
      `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    ]
  }

  for (const url of candidates) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(12_000) })
      if (!res.ok) continue
      const arr = await res.arrayBuffer()
      const buf = Buffer.from(arr)
      // YouTube returns a 120x90 grey placeholder (~1 KB) for missing resolutions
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
  vibeTag?: string
  showTitleBanner?: boolean
}): Promise<Buffer> {
  const overlay1280 = await sharp(params.overlayImage)
    .resize(1280, 720, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()

  const layers: sharp.OverlayOptions[] = []
  if (params.showTitleBanner !== false && params.headline) {
    layers.push({
      input: buildTitleBannerSvg(params.headline, params.dateBadge || '4K DASHCAM', params.vibeTag),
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
  vibeTag?: string
  originalThumbnailUrl?: string
  youtubeThumbnailUrl?: string
  syncedMediaId?: number | string
  bytes?: number
  previewBase64?: string
  reason?: string
}

/**
 * Replaces the Post's single R2 `meta.image` Media doc in-place (zero duplicate
 * thumbnails in R2) and revalidates `/videos`, `/posts`, and `/posts/[slug]` so
 * card grids reflect the new thumbnail immediately.
 */
export async function syncThumbnailToPostMeta(
  payload: Payload,
  params: {
    tenantId: number | string
    postId: number | string
    videoId: string
    imageBuffer: Buffer
    altText: string
  },
): Promise<number | string | undefined> {
  const existingPost = (await payload
    .findByID({
      collection: 'posts',
      id: params.postId,
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)) as {
    slug?: string
    meta?: { image?: number | string | { id?: number | string }; [k: string]: unknown }
    hero?: { type?: string; media?: number | string | { id?: number | string }; [k: string]: unknown }
  } | null
  if (!existingPost) return undefined

  const rawExistingMedia = existingPost.meta?.image
  const existingMediaId =
    rawExistingMedia && typeof rawExistingMedia === 'object'
      ? rawExistingMedia.id
      : rawExistingMedia

  const filePayload = {
    data: params.imageBuffer,
    mimetype: 'image/jpeg',
    // Unique timestamped filename busts Cloudflare/browser cache while Payload deletes the old R2 object
    name: `yt-${params.videoId}-${Date.now()}.jpg`,
    size: params.imageBuffer.length,
  }

  let finalMediaId: number | string | undefined

  if (existingMediaId) {
    // Update the single existing Media doc in-place (no duplicate R2 thumbnail!)
    try {
      const updated = (await (payload as any).update({
        collection: 'media',
        id: existingMediaId,
        data: {
          alt: params.altText.slice(0, 180),
        },
        file: filePayload,
        overrideAccess: true,
      })) as { id?: number | string } | null
      if (updated?.id) finalMediaId = updated.id
    } catch {
      // Fallback: create replacement and delete old media so we still only keep 1
      const created = (await (payload as any).create({
        collection: 'media',
        data: {
          alt: params.altText.slice(0, 180),
          tenant: Number(params.tenantId),
        },
        file: filePayload,
        overrideAccess: true,
      })) as { id?: number | string } | null
      if (created?.id) {
        finalMediaId = created.id
        await (payload as any)
          .delete({ collection: 'media', id: existingMediaId, overrideAccess: true })
          .catch(() => {})
      }
    }
  } else {
    const created = (await (payload as any).create({
      collection: 'media',
      data: {
        alt: params.altText.slice(0, 180),
        tenant: Number(params.tenantId),
      },
      file: filePayload,
      overrideAccess: true,
    })) as { id?: number | string } | null
    if (created?.id) finalMediaId = created.id
  }

  if (!finalMediaId) return undefined

  const patchData: Record<string, unknown> = {
    meta: {
      ...(existingPost.meta || {}),
      image: finalMediaId,
    },
  }
  if (existingPost.hero && existingPost.hero.type && existingPost.hero.type !== 'none') {
    patchData.hero = {
      ...existingPost.hero,
      media: finalMediaId,
    }
  }

  await (payload as any).update({
    collection: 'posts',
    id: params.postId,
    data: patchData,
    overrideAccess: true,
    context: { disableTranscriptIndex: true },
  })

  try {
    const { revalidatePath } = await import('next/cache')
    revalidatePath('/videos')
    revalidatePath('/posts')
    if (existingPost.slug) revalidatePath(`/posts/${existingPost.slug}`)
  } catch {
    // Non-fatal outside Next request context
  }

  return finalMediaId
}

/**
 * Pulls the current live YouTube thumbnail (`maxresdefault` / `sddefault` / `hqdefault`)
 * and syncs it into the Post's single R2 `meta.image` Media doc so card grids match YouTube.
 */
export async function syncLiveYouTubeThumbnailToPost(
  payload: Payload,
  params: { tenantId: number | string; videoId: string; postId?: number | string },
): Promise<{ ok: boolean; mediaId?: number | string; sourceUrl?: string; reason?: string }> {
  let postId = params.postId
  let title = params.videoId
  if (!postId) {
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
    const doc = found.docs[0] as { id?: number | string; title?: string } | undefined
    if (!doc?.id) return { ok: false, reason: 'post_not_found' }
    postId = doc.id
    title = doc.title || title
  }
  const thumb = await fetchBestYouTubeThumbnail(params.videoId)
  const mediaId = await syncThumbnailToPostMeta(payload, {
    tenantId: params.tenantId,
    postId,
    videoId: params.videoId,
    imageBuffer: thumb.buffer,
    altText: `${title} — YouTube Thumbnail`,
  })
  return { ok: Boolean(mediaId), mediaId, sourceUrl: thumb.url }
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
    vibeTagOverride?: string
    frameSource?: ThumbnailFrameSource
    dryRun?: boolean
    force?: boolean
    includePreviewBase64?: boolean
  },
): Promise<EnhanceSingleResult> {
  const cfg = await getThumbnailEnhancerConfig(payload, params.tenantId)
  const ledger = await getThumbnailEnhancerLedger(payload, params.tenantId)
  const alreadyProcessed = Boolean(ledger.processed[params.videoId])

  if (!params.force && !params.dryRun && alreadyProcessed) {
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
  const vibeTag =
    params.vibeTagOverride !== undefined
      ? params.vibeTagOverride.trim() || undefined
      : parsed.vibeTag

  const [overlayImage, thumb] = await Promise.all([
    loadOverlayBuffer(payload, cfg),
    fetchBestYouTubeThumbnail(params.videoId, {
      frameSource: params.frameSource,
      avoidCustomThumbnail: alreadyProcessed,
    }),
  ])

  const compositeBuf = await compositeDashcamThumbnail({
    baseImage: thumb.buffer,
    overlayImage,
    headline,
    dateBadge,
    vibeTag,
    showTitleBanner: cfg.showTitleBanner !== false,
  })

  if (params.dryRun) {
    return {
      ok: true,
      dryRun: true,
      videoId: params.videoId,
      headline,
      dateBadge,
      ...(vibeTag ? { vibeTag } : {}),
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
      ...(vibeTag ? { vibeTag } : {}),
      originalThumbnailUrl: thumb.url,
      bytes: compositeBuf.length,
      reason: pushRes.reason || 'youtube_upload_failed',
    }
  }

  // Sync the newly uploaded 1280x720 thumbnail into the Post's SINGLE R2 Media doc in-place
  // (zero duplicate thumbnails in R2) so /videos cards, Studio, and OG shares match YouTube immediately.
  let syncedMediaId: number | string | undefined
  if (postId) {
    try {
      syncedMediaId = await syncThumbnailToPostMeta(payload, {
        tenantId: params.tenantId,
        postId,
        videoId: params.videoId,
        imageBuffer: compositeBuf,
        altText: `${headline} — YouTube Thumbnail (${params.videoId})`,
      })
    } catch {
      // Non-fatal: YouTube thumbnail already succeeded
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
    ...(vibeTag ? { vibeTag } : {}),
    originalThumbnailUrl: thumb.url,
    youtubeThumbnailUrl: pushRes.thumbnailUrl,
    ...(syncedMediaId ? { syncedMediaId } : {}),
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
