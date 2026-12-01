/**
 * Reciprocal YouTube Transcript -> Timestamped Description & Navigational Clues
 *
 * Turns a video's timestamped transcript segments into:
 *   - A concise 2-3 sentence editorial overview (`summary`)
 *   - YouTube-compatible `[MM:SS]` navigational chapters (`chapters`)
 *   - Search/SEO navigational keywords (`keywords`)
 *   - A copy-pasteable YouTube Studio description (`youtubeDescription`)
 *
 * Uses Gemini 2.5 Flash when `GOOGLE_AI_API_KEY` is present, with a fast
 * zero-cost deterministic fallback so imports never fail or block.
 */
import { formatTimestamp, type TranscriptSegment } from '@/utilities/transcriptUtils'

export interface VideoChapter {
  timestamp: string
  startSec: number
  label: string
}

export interface ReciprocalVideoMeta {
  summary: string
  chapters: VideoChapter[]
  keywords: string[]
  youtubeDescription: string
  generator: 'gemini' | 'deterministic'
}

function buildDeterministicChapters(segments: TranscriptSegment[]): VideoChapter[] {
  if (!segments.length) return []
  const timed = segments.filter((s) => typeof s.startSec === 'number' && s.startSec >= 0 && s.text.trim())
  if (!timed.length) return []

  const lastSec = timed[timed.length - 1]!.startSec
  const targetCount = lastSec < 180 ? 3 : lastSec < 600 ? 5 : 7
  const step = Math.max(1, Math.floor(timed.length / targetCount))
  const chapters: VideoChapter[] = []
  const seenSec = new Set<number>()

  for (let i = 0; i < timed.length && chapters.length < targetCount; i += step) {
    const seg = timed[i]!
    const sec = i === 0 ? 0 : Math.floor(seg.startSec)
    if (seenSec.has(sec)) continue
    seenSec.add(sec)
    const snippet = seg.text
      .replace(/\s+/g, ' ')
      .trim()
      .split(/[.!?]/)[0]
      ?.trim()
      .slice(0, 64)
    if (!snippet) continue
    chapters.push({
      timestamp: formatTimestamp(sec) || '00:00',
      startSec: sec,
      label: i === 0 ? `Intro — ${snippet}` : snippet,
    })
  }
  return chapters
}

export function formatYouTubeDescription(params: {
  summary: string
  chapters: VideoChapter[]
  keywords: string[]
  existingDescription?: string
}): string {
  const parts: string[] = []
  if (params.summary.trim()) parts.push(params.summary.trim())
  if (params.chapters.length >= 2) {
    parts.push(
      'Chapters:\n' +
        params.chapters.map((c) => `${c.timestamp} ${c.label}`).join('\n'),
    )
  }
  if (params.keywords.length > 0) {
    parts.push(`Topics: ${params.keywords.join(' · ')}`)
  }
  if (params.existingDescription?.trim() && !params.summary.includes(params.existingDescription.trim().slice(0, 40))) {
    parts.push(params.existingDescription.trim().slice(0, 400))
  }
  return parts.join('\n\n')
}

export function buildDeterministicReciprocalMeta(params: {
  title: string
  description?: string
  segments: TranscriptSegment[]
  fullText?: string
}): ReciprocalVideoMeta {
  const rawText = (
    params.fullText ||
    params.segments.map((s) => s.text).join(' ')
  )
    .replace(/\s+/g, ' ')
    .trim()

  const summary =
    params.description?.trim() && params.description.trim().length > 40
      ? params.description.trim().slice(0, 260)
      : rawText.slice(0, 240) + (rawText.length > 240 ? '…' : '')

  const chapters = buildDeterministicChapters(params.segments)

  // Extract simple high-signal title words as fallback keywords
  const stop = new Set(['the', 'and', 'for', 'with', 'from', 'this', 'that', 'into', 'about', 'your', 'our', 'are', 'was'])
  const keywords = Array.from(
    new Set(
      params.title
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 4 && !stop.has(w)),
    ),
  ).slice(0, 6)

  return {
    summary: summary || params.title,
    chapters,
    keywords,
    youtubeDescription: formatYouTubeDescription({
      summary: summary || params.title,
      chapters,
      keywords,
      existingDescription: params.description,
    }),
    generator: 'deterministic',
  }
}

/**
 * Generates a timestamped chapter breakdown, summary, and navigational keywords
 * from a YouTube transcript using Gemini 2.5 Flash (falling back gracefully to
 * deterministic chapter extraction if no key is set or the API call fails).
 */
export async function generateReciprocalVideoMeta(params: {
  title: string
  channelName?: string
  description?: string
  segments: TranscriptSegment[]
  fullText?: string
}): Promise<ReciprocalVideoMeta> {
  const fallback = buildDeterministicReciprocalMeta(params)
  const apiKey = process.env.GOOGLE_AI_API_KEY
  if (!apiKey || params.segments.length < 3) {
    return fallback
  }

  // Compact timestamped excerpt (cap ~18k chars so Flash stays instant & pennies-cheap)
  const lines: string[] = []
  let totalChars = 0
  for (const seg of params.segments) {
    const ts = formatTimestamp(seg.startSec) || '00:00'
    const line = `[${ts}] ${seg.text.replace(/\s+/g, ' ').trim()}`
    if (totalChars + line.length > 18_000) break
    lines.push(line)
    totalChars += line.length + 1
  }

  const prompt = [
    'You are an editorial video archivist. Given the timestamped YouTube transcript below, emit strict JSON only (no markdown fences) with:',
    '- "summary": concise 2-3 sentence overview of what happens or is discussed (max 280 chars).',
    '- "chapters": array of 3 to 8 navigational chapters [{"startSec": number, "label": string (max 60 chars)}]. First chapter MUST have startSec: 0.',
    '- "keywords": array of 4 to 8 topical/location/theme keywords.',
    '',
    `Title: ${params.title}`,
    params.channelName ? `Channel: ${params.channelName}` : '',
    '',
    'Transcript:',
    lines.join('\n'),
  ]
    .filter(Boolean)
    .join('\n')

  try {
    const model = process.env.GOOGLE_MODEL || 'gemini-2.5-flash'
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      }),
      signal: AbortSignal.timeout(15_000),
    })

    if (!res.ok) return fallback
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
    }
    const raw = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim()
    if (!raw) return fallback

    const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, '')) as {
      summary?: string
      chapters?: Array<{ startSec?: number; label?: string }>
      keywords?: string[]
    }

    const summary =
      typeof parsed.summary === 'string' && parsed.summary.trim().length > 10
        ? parsed.summary.trim().slice(0, 340)
        : fallback.summary

    const chapters: VideoChapter[] = Array.isArray(parsed.chapters)
      ? parsed.chapters
          .filter((c) => typeof c?.startSec === 'number' && Number.isFinite(c.startSec) && typeof c?.label === 'string' && c.label.trim())
          .map((c) => {
            const sec = Math.max(0, Math.floor(c.startSec!))
            return {
              timestamp: formatTimestamp(sec) || '00:00',
              startSec: sec,
              label: c.label!.trim().slice(0, 72),
            }
          })
          .sort((a, b) => a.startSec - b.startSec)
          .slice(0, 10)
      : fallback.chapters

    const keywords = Array.isArray(parsed.keywords)
      ? parsed.keywords
          .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
          .map((k) => k.trim().slice(0, 32))
          .slice(0, 8)
      : fallback.keywords

    return {
      summary,
      chapters: chapters.length >= 2 ? chapters : fallback.chapters,
      keywords: keywords.length > 0 ? keywords : fallback.keywords,
      youtubeDescription: formatYouTubeDescription({
        summary,
        chapters: chapters.length >= 2 ? chapters : fallback.chapters,
        keywords: keywords.length > 0 ? keywords : fallback.keywords,
        existingDescription: params.description,
      }),
      generator: 'gemini',
    }
  } catch {
    return fallback
  }
}
