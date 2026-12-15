/**
 * Shared Video Duration, Length-Bucket, and Clip-Pointer Utilities
 *
 * Pure, zero-dependency helpers used across:
 *   - UAP / Creator YouTube Harvester & Daily Précis
 *   - Posts collection (`durationSeconds`, `videoMeta`)
 *   - Enhanced RAG (`post_transcript_chunks.duration_seconds` / `chunk_kind`)
 *   - PostCard duration pills, ArchiveBlock length filters, and YouTubeWatchPane
 */

export type VideoLengthBucket = 'clip' | 'segment' | 'show' | 'road-trip'

export interface VideoLengthBucketDef {
  id: VideoLengthBucket
  label: string
  shortLabel: string
  minSec: number
  maxSec: number | null
}

export const VIDEO_LENGTH_BUCKETS: readonly VideoLengthBucketDef[] = [
  { id: 'clip', label: 'Quick Clips (<10m)', shortLabel: 'Clip', minSec: 0, maxSec: 599 },
  { id: 'segment', label: 'Segments (10–45m)', shortLabel: 'Segment', minSec: 600, maxSec: 2699 },
  { id: 'show', label: 'Full Shows (45m–3h)', shortLabel: 'Show', minSec: 2700, maxSec: 10799 },
  { id: 'road-trip', label: 'Road Trips (3h+)', shortLabel: 'Road Trip', minSec: 10800, maxSec: null },
] as const

export type ClipPlatform = 'youtube' | 'tiktok' | 'instagram' | 'reddit' | 'x' | 'other'

export interface VideoClipPointer {
  title: string
  startSec: number
  endSec?: number | null
  summary?: string | null
  sourceUrl?: string | null
  creatorHandle?: string | null
  platform?: ClipPlatform | null
  /** Traced original uploader / primary witness handle when resolved by trace_clip_origin */
  originalPoster?: string | null
  /** Direct URL to earliest traced source upload */
  originalUrl?: string | null
  /** Earliest upload / sighting date discovered during provenance trace */
  firstSeenDate?: string | null
  /** Number of harvested videos in the archive referencing this same LCD clip/episode */
  lcdCount?: number | null
  /** Short provenance note (e.g. watermark clue, repost trail) */
  provenanceNote?: string | null
}

export interface PostVideoMeta {
  videoId?: string | null
  channelId?: string | null
  channelTitle?: string | null
  durationLabel?: string | null
  lengthBucket?: VideoLengthBucket | null
  featuredStartSec?: number | null
  featuredEndSec?: number | null
  hookSummary?: string | null
  playlistId?: string | null
  isDailyPrecis?: boolean
  /** True when ingested automatically by a portal's own YouTube Channel Poller connector */
  isChannelSync?: boolean
  harvestedAt?: string | null
  clips?: VideoClipPointer[]
}

/**
 * Parse ISO 8601 YouTube duration (e.g. `PT3H14M22S`, `PT4M12S`, `PT58S`, `P1DT2H`)
 * into whole seconds. Returns `null` for live streams (`P0D`) or invalid input.
 */
export function parseIsoDurationToSeconds(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== 'string') return null
  const trimmed = iso.trim().toUpperCase()
  const match = trimmed.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/)
  if (!match) return null
  const days = Number(match[1] || 0)
  const hours = Number(match[2] || 0)
  const minutes = Number(match[3] || 0)
  const seconds = Number(match[4] || 0)
  const total = days * 86400 + hours * 3600 + minutes * 60 + seconds
  return total > 0 ? total : null
}

/**
 * Format duration seconds into YouTube-style pill label: `04:12` or `3:14:22`.
 */
export function formatDurationLabel(seconds: number | null | undefined): string | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null
  const total = Math.floor(seconds)
  const hrs = Math.floor(total / 3600)
  const mins = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`
  }
  return `${pad(mins)}:${pad(secs)}`
}

/**
 * Classify duration seconds into a scannable consumption tier.
 * Duration >= 3 hours (10,800s) is classified as `'road-trip'`.
 */
export function classifyVideoLength(seconds: number | null | undefined): VideoLengthBucket | null {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null
  if (seconds >= 10800) return 'road-trip'
  if (seconds >= 2700) return 'show'
  if (seconds >= 600) return 'segment'
  return 'clip'
}

export function getLengthBucketRange(bucket: string | null | undefined): {
  minSec?: number
  maxSec?: number
} | null {
  if (!bucket) return null
  const found = VIDEO_LENGTH_BUCKETS.find((b) => b.id === bucket.toLowerCase())
  if (!found) return null
  return {
    minSec: found.minSec,
    ...(found.maxSec != null ? { maxSec: found.maxSec } : {}),
  }
}

/**
 * Safely normalize raw `videoMeta` JSON from Payload/Postgres into a typed `PostVideoMeta`.
 */
export function normalizePostVideoMeta(
  raw: unknown,
  durationSeconds?: number | null,
): PostVideoMeta | null {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
  const dur =
    typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds > 0
      ? Math.floor(durationSeconds)
      : null

  if (!obj && dur == null) return null

  const rawClips = Array.isArray(obj?.clips) ? obj.clips : []
  const clips: VideoClipPointer[] = []
  for (const item of rawClips) {
    if (!item || typeof item !== 'object') continue
    const c = item as Record<string, unknown>
    const title = typeof c.title === 'string' ? c.title.trim() : ''
    const startSec = typeof c.startSec === 'number' && Number.isFinite(c.startSec) ? Math.max(0, Math.floor(c.startSec)) : null
    if (!title || startSec === null) continue
    clips.push({
      title,
      startSec,
      endSec:
        typeof c.endSec === 'number' && Number.isFinite(c.endSec) && c.endSec > startSec
          ? Math.floor(c.endSec)
          : null,
      summary: typeof c.summary === 'string' && c.summary.trim() ? c.summary.trim() : null,
      sourceUrl: typeof c.sourceUrl === 'string' && c.sourceUrl.trim() ? c.sourceUrl.trim() : null,
      creatorHandle:
        typeof c.creatorHandle === 'string' && c.creatorHandle.trim() ? c.creatorHandle.trim() : null,
      platform:
        c.platform === 'youtube' ||
        c.platform === 'tiktok' ||
        c.platform === 'instagram' ||
        c.platform === 'reddit' ||
        c.platform === 'x' ||
        c.platform === 'other'
          ? c.platform
          : null,
      originalPoster:
        typeof c.originalPoster === 'string' && c.originalPoster.trim() ? c.originalPoster.trim() : null,
      originalUrl:
        typeof c.originalUrl === 'string' && c.originalUrl.trim() ? c.originalUrl.trim() : null,
      firstSeenDate:
        typeof c.firstSeenDate === 'string' && c.firstSeenDate.trim() ? c.firstSeenDate.trim() : null,
      lcdCount:
        typeof c.lcdCount === 'number' && Number.isFinite(c.lcdCount) && c.lcdCount > 1
          ? Math.floor(c.lcdCount)
          : null,
      provenanceNote:
        typeof c.provenanceNote === 'string' && c.provenanceNote.trim() ? c.provenanceNote.trim() : null,
    })
  }
  clips.sort((a, b) => a.startSec - b.startSec)

  const bucketFromObj =
    obj?.lengthBucket === 'clip' ||
    obj?.lengthBucket === 'segment' ||
    obj?.lengthBucket === 'show' ||
    obj?.lengthBucket === 'road-trip'
      ? obj.lengthBucket
      : null

  return {
    videoId: typeof obj?.videoId === 'string' ? obj.videoId : null,
    channelId: typeof obj?.channelId === 'string' ? obj.channelId : null,
    channelTitle: typeof obj?.channelTitle === 'string' ? obj.channelTitle : null,
    durationLabel:
      (typeof obj?.durationLabel === 'string' && obj.durationLabel.trim()) ||
      formatDurationLabel(dur),
    lengthBucket: bucketFromObj || classifyVideoLength(dur),
    featuredStartSec:
      typeof obj?.featuredStartSec === 'number' && Number.isFinite(obj.featuredStartSec)
        ? Math.max(0, Math.floor(obj.featuredStartSec))
        : null,
    featuredEndSec:
      typeof obj?.featuredEndSec === 'number' && Number.isFinite(obj.featuredEndSec)
        ? Math.max(0, Math.floor(obj.featuredEndSec))
        : null,
    hookSummary: typeof obj?.hookSummary === 'string' && obj.hookSummary.trim() ? obj.hookSummary.trim() : null,
    playlistId: typeof obj?.playlistId === 'string' && obj.playlistId.trim() ? obj.playlistId.trim() : null,
    isDailyPrecis: Boolean(obj?.isDailyPrecis),
    isChannelSync: Boolean(obj?.isChannelSync),
    harvestedAt: typeof obj?.harvestedAt === 'string' ? obj.harvestedAt : null,
    clips,
  }
}
