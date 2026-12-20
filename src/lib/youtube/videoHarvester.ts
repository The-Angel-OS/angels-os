/**
 * Tenant-Isolated YouTube Video Harvester, AI Filter Builder & Daily Précis Engine
 *
 * Powers daily curation for portals like `uap.spacesangels.com` (and any future
 * Angel OS creator/research portal) with zero hardcoded global credentials:
 *
 *   1. Per-tenant config stored in `SettingService` (`VideoHarvester / config`).
 *   2. Per-tenant YouTube OAuth (`YouTubeOAuth / channel / tokens`) manages
 *      Unlisted category playlists automatically (`playlists.insert` + `playlistItems.insert`).
 *   3. AI Filter Builder (`buildAiHarvesterFilter`) turns a plain-English editorial
 *      brief into recommended channels, search queries, negative keywords, and categories.
 *   4. Daily Harvest (`runVideoHarvesterForTenant`):
 *      - Polls configured channels (cheap RSS + batch `videos.list` for ISO duration)
 *        plus optional keyword search queries (`search.list`).
 *      - Deduplicates by YouTube videoId (`sourceUrl` contains `videoId`).
 *      - Extracts transcript + uses Gemini Flash to identify the **featured best part**
 *        (`featuredStartSec`..`featuredEndSec`), nested TikTok/clip pointers (`clips[]`),
 *        and optional WGS-84 sighting coordinates (`geo`).
 *      - Saves directly into `Posts` (`durationSeconds`, `videoMeta`, `Transcript` block, `geo`).
 *      - Synthesizes a single above-the-fold **Daily Précis** post (`daily-precis` category)
 *        with direct `/posts/[slug]?t=...` jump links into today's harvested clips.
 *      - Posts **1 clean Daily Précis card** to the community channel (`#uap-wire`) and
 *        **1 compact Audit Receipt** to the private ops channel (`#harvester-log`).
 */
import type { Payload } from 'payload'

import { getJsonSetting, setJsonSetting } from '@/services/SettingService'
import {
  addVideoToYouTubePlaylist,
  ensureYouTubePlaylist,
  fetchLikedYouTubeVideos,
  fetchYouTubeVideosBatch,
  getValidYouTubeAccessToken,
  searchYouTubeVideosApi,
  type LikedYouTubeVideoItem,
} from '@/lib/youtube/youtubeOAuth'
import { fetchYouTubeChannelFeed } from '@/utilities/youtubeMetadata'
import { fetchYouTubeTranscript } from '@/utilities/youtubeTranscripts'
import {
  classifyVideoLength,
  formatDurationLabel,
  parseIsoDurationToSeconds,
  type PostVideoMeta,
  type VideoClipPointer,
} from '@/utilities/videoMeta'
import { formatTimestamp, type TranscriptSegment } from '@/utilities/transcriptUtils'
import { createSystemActionContent } from '@/utilities/messageContent'
import { generateImage } from '@/utilities/imageGeneration'
import { logCaughtError } from '@/utilities/logError'

const ENTITY_HARVESTER = 'VideoHarvester'
const ENTITY_CONFIG_ID = 'config'
const SETTING_CONFIG = 'profile'
const SETTING_PROFILES_INDEX = 'profiles_index'
const SETTING_LAST_RECEIPT = 'last_receipt'

export interface HarvesterProfileSummary {
  profileId: string
  profileName: string
  enabled: boolean
  precisCategoryName: string
  updatedAt?: string
}

export interface HarvesterWriteBackOptions {
  /** Generate an AI-polished title & push to YouTube when OAuth is connected. */
  generateTitle?: boolean
  /** Composite the portal brand overlay + title onto thumbnails and push via thumbnails.set. */
  generateThumbnailOverlay?: boolean
  /** Remove processed videos from queuePlaylistId once digested. */
  clearFromQueuePlaylist?: boolean
}

export function sanitizeHarvesterProfileId(raw?: string | null): string {
  if (!raw || !raw.trim() || raw.trim().toLowerCase() === 'default') return 'default'
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return slug || 'default'
}

function profileSettingKey(profileId?: string | null): string {
  const id = sanitizeHarvesterProfileId(profileId)
  return id === 'default' ? SETTING_CONFIG : `${SETTING_CONFIG}:${id}`
}

function receiptSettingKey(profileId?: string | null): string {
  const id = sanitizeHarvesterProfileId(profileId)
  return id === 'default' ? SETTING_LAST_RECEIPT : `${SETTING_LAST_RECEIPT}:${id}`
}

export interface HarvesterChannelSource {
  channelId: string
  title?: string
  category?: string
}

export type HarvesterSourceMode = 'liked' | 'channels'

export interface HarvesterConfig {
  /** Named digest instance ID ('default' for primary, or e.g. 'paranormal', 'creators', 'liked-queue'). */
  profileId?: string
  /** Display name for this Daily Digest instance (e.g. 'UAP Digest', 'Liked & Queue Digest'). */
  profileName?: string
  enabled: boolean
  /**
   * Exclusive source mode:
   * - `'liked'`: Curated Liked Videos (`myRating=like`) across ALL channels on YouTube, filtered strictly by `editorialBrief` + `excludeKeywords`. Ignores `channels` & `searchQueries`.
   * - `'channels'`: Polls tracked `channels` RSS feeds and `searchQueries`.
   */
  sourceMode?: HarvesterSourceMode
  editorialBrief: string
  channels: HarvesterChannelSource[]
  /** Mirrors `sourceMode === 'liked'` for backward compatibility. */
  includeLikedVideos?: boolean
  /** Which linked YouTube OAuth account to pull Liked Videos / Playlists from ('default' or e.g. 'personal-liked'). */
  sourceAccountKey?: string
  /** Days of Liked Videos history to sweep in Liked mode (default 7, range 1..30). */
  likedLookbackDays?: number
  /** Max Liked Videos to paginate across YouTube pages per run (default 350, range 50..600). */
  likedScanDepth?: number
  /** Legacy queue playlist ID (retained for schema compatibility; no write-back performed by Harvester). */
  queuePlaylistId?: string
  /** Legacy write-back field (Harvester is strictly read-only on third-party/Liked feeds; write-back lives on YouTube Channel Poller). */
  writeBack?: HarvesterWriteBackOptions
  searchQueries: string[]
  excludeKeywords: string[]
  defaultCategory: string
  maxVideosPerRun: number
  maxPerChannelPerRun: number
  maxDurationSeconds?: number | null
  lookbackHours: number
  publishStatus: 'draft' | 'published'
  autoManagePlaylists: boolean
  playlistPrivacy: 'unlisted' | 'private' | 'public'
  categoryPlaylists: Record<string, string>
  generateDailyPrecis: boolean
  precisCategoryName: string
  communityChannelSlug: string
  auditChannelSlug: string
  updatedAt?: string
}

export interface HarvesterAuditReceipt {
  runAt: string
  tenantId: number
  profileId?: string
  sourceMode?: HarvesterSourceMode
  status: 'SUCCESS' | 'PARTIAL' | 'FAILED'
  action: 'daily-harvest' | 'manual-harvest' | 'filter-updated'
  summary: string
  polledCandidates: number
  likedScanned?: number
  likedMatchedScope?: number
  createdPosts: number
  skippedDuplicates: number
  skippedDuration?: number
  lcdClustersFound?: number
  playlistAdded: number
  roadTripsFlagged: number
  precisPostId?: number | string | null
  precisPostSlug?: string | null
  createdPostSlugs: string[]
  errors: string[]
}

export const DEFAULT_UAP_HARVESTER_CONFIG: HarvesterConfig = {
  enabled: false,
  editorialBrief:
    'Credible UAP sighting clips, military pilot briefings, strange anomaly compilations (including YouTube videos aggregating TikTok sightings), and disclosure analysis. Exclude obvious CGI trailers, video games, and pranks. Frame the single highest-signal sighting moment and index individual clips with timestamps.',
  channels: [],
  searchQueries: [
    'UAP sighting clip',
    'UFO anomaly compilation',
    'UAP disclosure briefing',
  ],
  excludeKeywords: ['trailer', 'gameplay', 'fortnite', 'minecraft', 'prank', 'parody'],
  defaultCategory: 'UAP Clips',
  maxVideosPerRun: 6,
  maxPerChannelPerRun: 1,
  maxDurationSeconds: 2700,
  lookbackHours: 48,
  publishStatus: 'published',
  autoManagePlaylists: true,
  playlistPrivacy: 'unlisted',
  categoryPlaylists: {},
  generateDailyPrecis: true,
  precisCategoryName: 'Daily Précis',
  communityChannelSlug: 'uap-wire',
  auditChannelSlug: 'harvester-log',
}

export function normalizeHarvesterConfig(raw: unknown): HarvesterConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const channels: HarvesterChannelSource[] = Array.isArray(obj.channels)
    ? obj.channels
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .map((c) => ({
          channelId: String(c.channelId || '').trim(),
          ...(typeof c.title === 'string' && c.title.trim() ? { title: c.title.trim() } : {}),
          ...(typeof c.category === 'string' && c.category.trim() ? { category: c.category.trim() } : {}),
        }))
        .filter((c) => Boolean(c.channelId))
    : []

  const toStringArray = (val: unknown, fallback: string[]): string[] =>
    Array.isArray(val)
      ? val.map((v) => String(v || '').trim()).filter(Boolean)
      : fallback

  const categoryPlaylists: Record<string, string> = {}
  if (obj.categoryPlaylists && typeof obj.categoryPlaylists === 'object') {
    for (const [k, v] of Object.entries(obj.categoryPlaylists as Record<string, unknown>)) {
      if (k.trim() && typeof v === 'string' && v.trim()) {
        categoryPlaylists[k.trim()] = v.trim()
      }
    }
  }

  const wbRaw =
    obj.writeBack && typeof obj.writeBack === 'object'
      ? (obj.writeBack as Record<string, unknown>)
      : {}
  const profileId = sanitizeHarvesterProfileId(
    typeof obj.profileId === 'string' ? obj.profileId : 'default',
  )
  const resolvedSourceMode: HarvesterSourceMode =
    obj.sourceMode === 'liked' || obj.sourceMode === 'channels'
      ? obj.sourceMode
      : obj.includeLikedVideos
        ? 'liked'
        : 'channels'

  return {
    profileId,
    profileName:
      typeof obj.profileName === 'string' && obj.profileName.trim()
        ? obj.profileName.trim()
        : profileId === 'default'
          ? 'Primary Daily Digest'
          : profileId,
    enabled: Boolean(obj.enabled),
    sourceMode: resolvedSourceMode,
    editorialBrief:
      typeof obj.editorialBrief === 'string' && obj.editorialBrief.trim()
        ? obj.editorialBrief.trim()
        : DEFAULT_UAP_HARVESTER_CONFIG.editorialBrief,
    channels,
    includeLikedVideos: resolvedSourceMode === 'liked',
    sourceAccountKey:
      typeof obj.sourceAccountKey === 'string' && obj.sourceAccountKey.trim()
        ? obj.sourceAccountKey.trim()
        : 'default',
    likedLookbackDays: Math.max(1, Math.min(30, Number(obj.likedLookbackDays) || 7)),
    likedScanDepth: Math.max(50, Math.min(600, Number(obj.likedScanDepth) || 350)),
    ...(typeof obj.queuePlaylistId === 'string' && obj.queuePlaylistId.trim()
      ? { queuePlaylistId: obj.queuePlaylistId.trim() }
      : {}),
    writeBack: {
      generateTitle: Boolean(wbRaw.generateTitle),
      generateThumbnailOverlay: Boolean(wbRaw.generateThumbnailOverlay),
      clearFromQueuePlaylist: Boolean(wbRaw.clearFromQueuePlaylist),
    },
    searchQueries: toStringArray(obj.searchQueries, DEFAULT_UAP_HARVESTER_CONFIG.searchQueries),
    excludeKeywords: toStringArray(obj.excludeKeywords, DEFAULT_UAP_HARVESTER_CONFIG.excludeKeywords),
    defaultCategory:
      typeof obj.defaultCategory === 'string' && obj.defaultCategory.trim()
        ? obj.defaultCategory.trim()
        : DEFAULT_UAP_HARVESTER_CONFIG.defaultCategory,
    maxVideosPerRun: Math.max(1, Math.min(100, Number(obj.maxVideosPerRun) || 25)),
    maxPerChannelPerRun: Math.max(1, Math.min(5, Number(obj.maxPerChannelPerRun) || 1)),
    maxDurationSeconds:
      obj.maxDurationSeconds === null
        ? null
        : typeof obj.maxDurationSeconds === 'number' && Number.isFinite(obj.maxDurationSeconds) && obj.maxDurationSeconds > 0
          ? Math.floor(obj.maxDurationSeconds)
          : DEFAULT_UAP_HARVESTER_CONFIG.maxDurationSeconds,
    lookbackHours: Math.max(6, Math.min(168, Number(obj.lookbackHours) || 48)),
    publishStatus: obj.publishStatus === 'draft' ? 'draft' : 'published',
    autoManagePlaylists: obj.autoManagePlaylists !== false,
    playlistPrivacy:
      obj.playlistPrivacy === 'private' || obj.playlistPrivacy === 'public'
        ? obj.playlistPrivacy
        : 'unlisted',
    categoryPlaylists,
    generateDailyPrecis: obj.generateDailyPrecis !== false,
    precisCategoryName:
      typeof obj.precisCategoryName === 'string' && obj.precisCategoryName.trim()
        ? obj.precisCategoryName.trim()
        : DEFAULT_UAP_HARVESTER_CONFIG.precisCategoryName,
    communityChannelSlug:
      typeof obj.communityChannelSlug === 'string' && obj.communityChannelSlug.trim()
        ? obj.communityChannelSlug.trim()
        : DEFAULT_UAP_HARVESTER_CONFIG.communityChannelSlug,
    auditChannelSlug:
      typeof obj.auditChannelSlug === 'string' && obj.auditChannelSlug.trim()
        ? obj.auditChannelSlug.trim()
        : DEFAULT_UAP_HARVESTER_CONFIG.auditChannelSlug,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
  }
}

export async function listHarvesterProfiles(
  payload: Payload,
  tenantId: number | string,
): Promise<HarvesterProfileSummary[]> {
  try {
    const index =
      (await getJsonSetting<string[]>(
        payload,
        { entityName: ENTITY_HARVESTER, entityId: ENTITY_CONFIG_ID, tenantId: Number(tenantId) },
        SETTING_PROFILES_INDEX,
      )) || []
    const ids = Array.from(new Set(['default', ...index.map((id) => sanitizeHarvesterProfileId(id))]))
    const summaries: HarvesterProfileSummary[] = []
    for (const id of ids) {
      const cfg = await getHarvesterConfig(payload, tenantId, id)
      summaries.push({
        profileId: id,
        profileName: cfg.profileName || (id === 'default' ? 'Primary Daily Digest' : id),
        enabled: cfg.enabled,
        precisCategoryName: cfg.precisCategoryName,
        updatedAt: cfg.updatedAt,
      })
    }
    return summaries
  } catch {
    return [
      {
        profileId: 'default',
        profileName: 'Primary Daily Digest',
        enabled: false,
        precisCategoryName: DEFAULT_UAP_HARVESTER_CONFIG.precisCategoryName,
      },
    ]
  }
}

export async function getHarvesterConfig(
  payload: Payload,
  tenantId: number | string,
  profileId?: string | null,
): Promise<HarvesterConfig> {
  const safeId = sanitizeHarvesterProfileId(profileId)
  try {
    const raw = await getJsonSetting<HarvesterConfig>(
      payload,
      { entityName: ENTITY_HARVESTER, entityId: ENTITY_CONFIG_ID, tenantId: Number(tenantId) },
      profileSettingKey(safeId),
    )
    if (!raw) {
      return normalizeHarvesterConfig({
        ...DEFAULT_UAP_HARVESTER_CONFIG,
        profileId: safeId,
        profileName: safeId === 'default' ? 'Primary Daily Digest' : safeId,
      })
    }
    return normalizeHarvesterConfig({ ...raw, profileId: safeId })
  } catch {
    return normalizeHarvesterConfig({
      ...DEFAULT_UAP_HARVESTER_CONFIG,
      profileId: safeId,
    })
  }
}

export async function saveHarvesterConfig(
  payload: Payload,
  tenantId: number | string,
  config: Partial<HarvesterConfig>,
  profileId?: string | null,
): Promise<HarvesterConfig> {
  const safeId = sanitizeHarvesterProfileId(profileId ?? config.profileId)
  const existing = await getHarvesterConfig(payload, tenantId, safeId)
  const merged = normalizeHarvesterConfig({
    ...existing,
    ...config,
    profileId: safeId,
    updatedAt: new Date().toISOString(),
  })
  await setJsonSetting(
    payload,
    { entityName: ENTITY_HARVESTER, entityId: ENTITY_CONFIG_ID, tenantId: Number(tenantId) },
    profileSettingKey(safeId),
    merged,
    { isPrivate: false },
  )
  // Maintain profiles_index so multi-digest lists stay discoverable
  const currentIndex =
    (await getJsonSetting<string[]>(
      payload,
      { entityName: ENTITY_HARVESTER, entityId: ENTITY_CONFIG_ID, tenantId: Number(tenantId) },
      SETTING_PROFILES_INDEX,
    ).catch(() => null)) || ['default']
  if (!currentIndex.includes(safeId)) {
    const nextIndex = Array.from(new Set(['default', ...currentIndex, safeId]))
    await setJsonSetting(
      payload,
      { entityName: ENTITY_HARVESTER, entityId: ENTITY_CONFIG_ID, tenantId: Number(tenantId) },
      SETTING_PROFILES_INDEX,
      nextIndex,
      { isPrivate: false },
    )
  }
  return merged
}

export async function getLastHarvesterReceipt(
  payload: Payload,
  tenantId: number | string,
  profileId?: string | null,
): Promise<HarvesterAuditReceipt | null> {
  try {
    const val = await getJsonSetting<HarvesterAuditReceipt>(
      payload,
      { entityName: ENTITY_HARVESTER, entityId: ENTITY_CONFIG_ID, tenantId: Number(tenantId) },
      receiptSettingKey(profileId),
    )
    return val ?? null
  } catch {
    return null
  }
}

// ─── AI Filter Builder ───────────────────────────────────────────────────────

export interface AiFilterSuggestion {
  searchQueries: string[]
  excludeKeywords: string[]
  recommendedChannels: Array<{ handleOrName: string; category: string; rationale: string }>
  categories: string[]
  rationale: string
  generator: 'gemini' | 'deterministic'
}

export async function buildAiHarvesterFilter(brief: string): Promise<AiFilterSuggestion> {
  const cleanBrief = brief.trim() || DEFAULT_UAP_HARVESTER_CONFIG.editorialBrief
  const fallback: AiFilterSuggestion = {
    searchQueries: ['UAP sighting footage', 'UFO anomaly breakdown', 'UAP clips compilation'],
    excludeKeywords: ['trailer', 'gameplay', 'fortnite', 'minecraft', 'prank', 'parody'],
    recommendedChannels: [
      {
        handleOrName: '@TheBlackVaultOriginals',
        category: 'Disclosure & FOIA',
        rationale: 'Primary FOIA document breakdowns and military UAP briefings.',
      },
      {
        handleOrName: '@EyesOnCinema',
        category: 'Historic Cases',
        rationale: 'Archival witness interviews and rare sighting footage.',
      },
      {
        handleOrName: '@NewsNation',
        category: 'UAP News',
        rationale: 'Whistleblower interviews and congressional hearing clips.',
      },
    ],
    categories: ['UAP Clips', 'TikTok Compilations', 'Disclosure & FOIA', 'Road Trips'],
    rationale: 'Deterministic UAP baseline filter balancing sighting clips, compilations, and disclosure briefings.',
    generator: 'deterministic',
  }

  const apiKey = process.env.GOOGLE_AI_API_KEY
  if (!apiKey) return fallback

  const prompt = [
    'You are LEO, an editorial curator helping configure an automated YouTube video harvester.',
    'Given the user brief below, return STRICT JSON only (no markdown fences) with:',
    '- "searchQueries": 3 to 6 focused YouTube search queries',
    '- "excludeKeywords": 4 to 8 negative keywords to filter out noise/clickbait/gaming',
    '- "recommendedChannels": 3 to 6 objects [{"handleOrName": "@Handle or Name", "category": "Category", "rationale": "1 sentence"}]',
    '- "categories": 3 to 5 clean category names (each maps to an Unlisted YouTube playlist)',
    '- "rationale": 1-2 sentence explanation of this filter strategy',
    '',
    `Brief: ${cleanBrief}`,
  ].join('\n')

  try {
    const model = process.env.GOOGLE_MODEL || 'gemini-2.5-flash'
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.3,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(15_000),
      },
    )
    if (!res.ok) return fallback
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
    }
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || ''
    const parsed = JSON.parse(rawText.replace(/^```json\s*|\s*```$/g, '').trim()) as Partial<AiFilterSuggestion>
    if (!Array.isArray(parsed.searchQueries) || parsed.searchQueries.length === 0) {
      return fallback
    }
    return {
      searchQueries: parsed.searchQueries.map((s) => String(s).trim()).filter(Boolean).slice(0, 8),
      excludeKeywords: Array.isArray(parsed.excludeKeywords)
        ? parsed.excludeKeywords.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
        : fallback.excludeKeywords,
      recommendedChannels: Array.isArray(parsed.recommendedChannels)
        ? parsed.recommendedChannels
            .filter((c) => c && typeof c === 'object')
            .map((c) => ({
              handleOrName: String(c.handleOrName || '').trim(),
              category: String(c.category || 'UAP Clips').trim(),
              rationale: String(c.rationale || '').trim(),
            }))
            .filter((c) => Boolean(c.handleOrName))
            .slice(0, 8)
        : fallback.recommendedChannels,
      categories: Array.isArray(parsed.categories) && parsed.categories.length > 0
        ? parsed.categories.map((s) => String(s).trim()).filter(Boolean).slice(0, 6)
        : fallback.categories,
      rationale: typeof parsed.rationale === 'string' && parsed.rationale.trim()
        ? parsed.rationale.trim()
        : fallback.rationale,
      generator: 'gemini',
    }
  } catch {
    return fallback
  }
}

// ─── Description Chapter & TikTok Link Extraction (Deterministic) ────────────

/**
 * Parses `MM:SS` or `H:MM:SS` timestamp lines from a YouTube description into clip pointers.
 */
export function parseDescriptionClips(description: string): VideoClipPointer[] {
  if (!description) return []
  const lines = description.split(/\r?\n/)
  const clips: VideoClipPointer[] = []
  const seen = new Set<number>()

  for (const rawLine of lines) {
    const line = rawLine.trim()
    const match = line.match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–—|]?\s*(.+)$/)
    if (!match) continue
    const tsParts = match[1]!.split(':').map(Number)
    let sec = 0
    if (tsParts.length === 3) {
      sec = tsParts[0]! * 3600 + tsParts[1]! * 60 + tsParts[2]!
    } else if (tsParts.length === 2) {
      sec = tsParts[0]! * 60 + tsParts[1]!
    }
    if (!Number.isFinite(sec) || seen.has(sec)) continue
    seen.add(sec)

    const label = match[2]!.trim().slice(0, 90)
    if (!label) continue

    const tiktokMatch = label.match(/https?:\/\/(?:www\.|vm\.)?tiktok\.com\/\S+/i)
    const igMatch = label.match(/https?:\/\/(?:www\.)?instagram\.com\/\S+/i)
    const redditMatch = label.match(/https?:\/\/(?:www\.)?reddit\.com\/\S+/i)
    const xMatch = label.match(/https?:\/\/(?:www\.)?(?:x|twitter)\.com\/\S+/i)
    const handleMatch = label.match(/@([a-zA-Z0-9._-]{2,30})/)
    const detectedUrl =
      tiktokMatch?.[0] || igMatch?.[0] || redditMatch?.[0] || xMatch?.[0] || null
    const detectedPlatform: VideoClipPointer['platform'] =
      tiktokMatch || /tiktok/i.test(label)
        ? 'tiktok'
        : igMatch || /\b(?:instagram|ig|reel)\b/i.test(label)
          ? 'instagram'
          : redditMatch || /\b(?:reddit|r\/[a-z0-9_]+)\b/i.test(label)
            ? 'reddit'
            : xMatch
              ? 'x'
              : 'youtube'

    clips.push({
      title: label.replace(/https?:\/\/\S+/g, '').trim() || `Clip at ${match[1]}`,
      startSec: sec,
      sourceUrl: detectedUrl,
      creatorHandle: handleMatch ? `@${handleMatch[1]}` : null,
      platform: detectedPlatform,
    })
  }

  return clips.sort((a, b) => a.startSec - b.startSec).slice(0, 30)
}

// ─── AI Clip Framing & Sighting Analysis ─────────────────────────────────────

export interface AnalyzedVideoFrame {
  englishTitle?: string | null
  detectedLanguage?: string | null
  hookSummary: string
  featuredStartSec: number
  featuredEndSec: number | null
  clips: VideoClipPointer[]
  geo?: {
    latitude: number
    longitude: number
    locationName: string
    eventDate?: string
    category?: string
  } | null
}

export async function analyzeVideoForClips(params: {
  title: string
  description: string
  durationSeconds: number | null
  segments: TranscriptSegment[]
  editorialBrief: string
}): Promise<AnalyzedVideoFrame> {
  const descClips = parseDescriptionClips(params.description)
  const fallback: AnalyzedVideoFrame = {
    hookSummary:
      params.description.replace(/\s+/g, ' ').trim().slice(0, 240) ||
      `Curated video: ${params.title}`,
    featuredStartSec: descClips.find((c) => c.startSec > 0)?.startSec ?? 0,
    featuredEndSec: null,
    clips: descClips,
    geo: null,
  }

  const apiKey = process.env.GOOGLE_AI_API_KEY
  if (!apiKey) return fallback

  const transcriptLines: string[] = []
  let charBudget = 0
  for (const seg of params.segments) {
    const ts = formatTimestamp(seg.startSec) || '00:00'
    const line = `[${ts}] ${seg.text.replace(/\s+/g, ' ').trim()}`
    if (charBudget + line.length > 16_000) break
    transcriptLines.push(line)
    charBudget += line.length + 1
  }

  const prompt = [
    'You are LEO, an editorial curator framing a YouTube video for an English-language UAP/anomaly archive portal.',
    'IMPORTANT: If the title, description, or transcript is in Spanish or any non-English language, AUTOMATICALLY translate englishTitle, hookSummary, and every clip title/summary into clear, natural English.',
    `Editorial Brief: ${params.editorialBrief}`,
    'Return STRICT JSON only (no markdown fences):',
    '{',
    '  "englishTitle": "Natural English title (translated if non-English; otherwise keep original title)",',
    '  "detectedLanguage": "ISO 639-1 code e.g. en, es, pt, fr",',
    '  "hookSummary": "2-sentence editorial framing in English of the most compelling moment (max 280 chars)",',
    '  "featuredStartSec": number (seconds where the best sighting/clip begins; 0 if right away),',
    '  "featuredEndSec": number or null,',
    '  "clips": [{"title": "distinct sub-clip/segment label (max 75 chars)", "startSec": number, "endSec": number|null, "summary": "1 crisp sentence with location/witness/claim details", "creatorHandle": "@handle or u/user or spoken credit if mentioned, else null", "sourceUrl": "original TikTok/IG/Reddit/X URL if in description, else null", "platform": "tiktok"|"instagram"|"reddit"|"x"|"youtube"|"other"}] (if this is a compilation rolling up many TikTok/IG/Reddit clips, index EVERY distinct sub-clip up to 30)',,
    '  "geo": null OR {"latitude": number, "longitude": number, "locationName": "City, Region", "eventDate": "YYYY-MM-DD or YYYY", "category": "sighting"|"military"|"craft"|"anomaly"} (ONLY if a specific real-world sighting location is clearly identified)',
    '}',
    '',
    `Title: ${params.title}`,
    `Duration: ${formatDurationLabel(params.durationSeconds) || 'unknown'}`,
    `Description:\n${params.description.slice(0, 2500)}`,
    transcriptLines.length > 0 ? `Transcript:\n${transcriptLines.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  try {
    const model = process.env.GOOGLE_MODEL || 'gemini-2.5-flash'
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(18_000),
      },
    )
    if (!res.ok) return fallback
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
    }
    const raw = json.candidates?.[0]?.content?.parts?.[0]?.text || ''
    const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, '').trim()) as Record<string, unknown>

    const aiClips: VideoClipPointer[] = Array.isArray(parsed.clips)
      ? parsed.clips
          .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
          .map((c): VideoClipPointer => {
            const platform: VideoClipPointer['platform'] =
              c.platform === 'tiktok' ||
              c.platform === 'instagram' ||
              c.platform === 'reddit' ||
              c.platform === 'youtube' ||
              c.platform === 'x' ||
              c.platform === 'other'
                ? c.platform
                : 'youtube'
            return {
              title: String(c.title || '').trim().slice(0, 80),
              startSec: Math.max(0, Math.floor(Number(c.startSec) || 0)),
              endSec:
                typeof c.endSec === 'number' && Number.isFinite(c.endSec) && c.endSec > Number(c.startSec || 0)
                  ? Math.floor(c.endSec)
                  : null,
              summary: typeof c.summary === 'string' && c.summary.trim() ? c.summary.trim().slice(0, 220) : null,
              sourceUrl: typeof c.sourceUrl === 'string' && /^https?:\/\//i.test(c.sourceUrl.trim()) ? c.sourceUrl.trim() : null,
              creatorHandle: typeof c.creatorHandle === 'string' && c.creatorHandle.trim() ? c.creatorHandle.trim() : null,
              platform,
            }
          })
          .filter((c) => Boolean(c.title))
          .slice(0, 30)
      : []

    const rawGeo = parsed.geo && typeof parsed.geo === 'object' ? (parsed.geo as Record<string, unknown>) : null
    const geo =
      rawGeo &&
      typeof rawGeo.latitude === 'number' &&
      typeof rawGeo.longitude === 'number' &&
      Math.abs(rawGeo.latitude) <= 90 &&
      Math.abs(rawGeo.longitude) <= 180 &&
      typeof rawGeo.locationName === 'string' &&
      rawGeo.locationName.trim()
        ? {
            latitude: rawGeo.latitude,
            longitude: rawGeo.longitude,
            locationName: rawGeo.locationName.trim(),
            eventDate: typeof rawGeo.eventDate === 'string' ? rawGeo.eventDate.trim() : undefined,
            category: typeof rawGeo.category === 'string' ? rawGeo.category.trim() : 'sighting',
          }
        : null

    return {
      englishTitle:
        typeof parsed.englishTitle === 'string' && parsed.englishTitle.trim()
          ? parsed.englishTitle.trim().slice(0, 140)
          : null,
      detectedLanguage:
        typeof parsed.detectedLanguage === 'string' && parsed.detectedLanguage.trim()
          ? parsed.detectedLanguage.trim().toLowerCase().slice(0, 8)
          : null,
      hookSummary:
        typeof parsed.hookSummary === 'string' && parsed.hookSummary.trim()
          ? parsed.hookSummary.trim().slice(0, 320)
          : fallback.hookSummary,
      featuredStartSec:
        typeof parsed.featuredStartSec === 'number' && Number.isFinite(parsed.featuredStartSec)
          ? Math.max(0, Math.floor(parsed.featuredStartSec))
          : fallback.featuredStartSec,
      featuredEndSec:
        typeof parsed.featuredEndSec === 'number' && Number.isFinite(parsed.featuredEndSec)
          ? Math.max(0, Math.floor(parsed.featuredEndSec))
          : null,
      clips: aiClips.length > 0 ? aiClips : descClips,
      geo,
    }
  } catch {
    return fallback
  }
}

// ─── Lexical Content Helpers (Strictly h2/h3 — NEVER h1 per Rule 2C) ─────────

function lexicalTextNode(text: string, format = 0) {
  return {
    type: 'text',
    version: 1,
    text,
    format,
    mode: 'normal',
    style: '',
    detail: 0,
  }
}

function lexicalLinkNode(text: string, url: string) {
  return {
    type: 'link',
    version: 3,
    fields: {
      linkType: 'custom',
      url,
      newTab: url.startsWith('http'),
    },
    children: [lexicalTextNode(text, 1)],
    direction: 'ltr',
    format: '',
    indent: 0,
  }
}

function lexicalParagraph(children: unknown[]) {
  return {
    type: 'paragraph',
    version: 1,
    children,
    direction: 'ltr',
    format: '',
    indent: 0,
    textFormat: 0,
  }
}

function lexicalHeading(tag: 'h2' | 'h3', text: string) {
  return {
    type: 'heading',
    version: 1,
    tag,
    children: [lexicalTextNode(text)],
    direction: 'ltr',
    format: '',
    indent: 0,
  }
}

function buildContentBlock(children: unknown[], blockName?: string) {
  return {
    blockType: 'content',
    ...(blockName ? { blockName } : {}),
    columns: [
      {
        size: 'full',
        richText: {
          root: {
            type: 'root',
            version: 1,
            direction: 'ltr',
            format: '',
            indent: 0,
            children,
          },
        },
      },
    ],
  }
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72)
}

async function ensureCategoryId(
  payload: Payload,
  tenantId: number,
  name: string,
): Promise<number | string | null> {
  const clean = name.trim()
  if (!clean) return null
  const slug = slugify(clean)
  try {
    const existing = await payload.find({
      collection: 'categories',
      where: {
        and: [
          { tenant: { equals: tenantId } },
          { or: [{ slug: { equals: slug } }, { title: { equals: clean } }] },
        ],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    if (existing.docs?.[0]?.id != null) return existing.docs[0].id
    const created = await payload.create({
      collection: 'categories',
      data: {
        title: clean,
        slug,
        tenant: tenantId,
      } as never,
      overrideAccess: true,
    })
    return created.id
  } catch {
    return null
  }
}

// ─── Spaces Audit & Community Broadcast Helpers ──────────────────────────────

async function postToTenantSpaceChannel(
  payload: Payload,
  params: {
    tenantId: number
    channelSlug: string
    channelName: string
    channelDescription: string
    markdownText: string
    actionData: Record<string, unknown>
    messageType?: 'system' | 'announcement'
  },
): Promise<void> {
  try {
    const spacesRes = await payload.find({
      collection: 'spaces',
      where: { tenant: { equals: params.tenantId } },
      limit: 5,
      depth: 0,
      overrideAccess: true,
    })
    // Prefer a community/main space (non-dm)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const targetSpace = (spacesRes.docs || []).find((s: any) => !String(s.slug || '').startsWith('dm-')) || spacesRes.docs?.[0]
    if (!targetSpace?.id) return

    const existingCh = await payload.find({
      collection: 'channels',
      where: {
        and: [
          { space: { equals: targetSpace.id } },
          { slug: { equals: params.channelSlug } },
        ],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    let channelId: number | string | undefined = existingCh.docs?.[0]?.id
    if (!channelId) {
      const created = await payload.create({
        collection: 'channels',
        data: {
          name: params.channelName,
          slug: params.channelSlug,
          description: params.channelDescription,
          type: 'general',
          isDefault: false,
          space: targetSpace.id,
          tenant: params.tenantId,
        } as never,
        overrideAccess: true,
      })
      channelId = created.id
    }

    const content = createSystemActionContent(params.markdownText, params.actionData)
    await payload.create({
      collection: 'messages',
      data: {
        content,
        space: targetSpace.id,
        channel: params.channelSlug,
        channelRef: channelId,
        messageType: params.messageType || 'system',
        visibility: 'tenant',
        priority: 'normal',
        metadata: { source: 'video-harvester', ...params.actionData },
        tenant: params.tenantId,
      } as never,
      overrideAccess: true,
    })
  } catch (err) {
    logCaughtError('video-harvester/post-space', err)
  }
}

// ─── Main Orchestrator ───────────────────────────────────────────────────────

interface HarvestedItemSummary {
  postId: number | string
  slug: string
  title: string
  videoId: string
  channelTitle: string
  durationSeconds: number | null
  durationLabel: string | null
  lengthBucket: string | null
  featuredStartSec: number
  hookSummary: string
  clipCount: number
}

/**
 * Interleaves candidate videos round-robin across channels (newest-first per channel)
 * and enforces a per-channel fair-share cap so no single prolific channel hogs all
 * slots in a daily harvest.
 */
export function interleaveCandidatesRoundRobin<
  T extends { channelId: string; publishedAt?: string },
>(candidates: T[], maxPerChannel: number): T[] {
  const cap = Math.max(1, Math.floor(maxPerChannel || 1))
  const byChannel = new Map<string, T[]>()
  for (const item of candidates) {
    const key = item.channelId || 'unknown'
    const list = byChannel.get(key) || []
    list.push(item)
    byChannel.set(key, list)
  }

  for (const list of byChannel.values()) {
    list.sort((a, b) => Date.parse(b.publishedAt || '') - Date.parse(a.publishedAt || ''))
  }

  const queues = Array.from(byChannel.values()).map((list) => list.slice(0, cap))
  const result: T[] = []
  let round = 0
  let added = true
  while (added) {
    added = false
    for (const q of queues) {
      if (round < q.length) {
        result.push(q[round]!)
        added = true
      }
    }
    round++
  }
  return result
}

/**
 * Uses Gemini Flash in chunked parallel JSON passes (45 videos per batch) to filter
 * up to 600 Liked Videos down to ONLY videos that match this Digest's `editorialBrief`.
 * Fail-soft: if Gemini is unconfigured or errors on a chunk, keeps that chunk's candidates.
 */
async function filterLikedVideosByEditorialBrief(
  videos: LikedYouTubeVideoItem[],
  editorialBrief: string,
): Promise<Set<string>> {
  const allIds = new Set(videos.map((v) => v.videoId))
  const apiKey = process.env.GOOGLE_AI_API_KEY
  if (!apiKey || videos.length === 0 || !editorialBrief.trim()) return allIds

  const model = process.env.GOOGLE_MODEL || 'gemini-2.5-flash'
  const CHUNK_SIZE = 45
  const chunks: LikedYouTubeVideoItem[][] = []
  for (let i = 0; i < videos.length; i += CHUNK_SIZE) {
    chunks.push(videos.slice(i, i + CHUNK_SIZE))
  }

  const kept = new Set<string>()
  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        const compact = chunk.map((v) => ({
          id: v.videoId,
          title: v.title.slice(0, 140),
          channel: v.channelTitle.slice(0, 80),
          snippet: v.description.slice(0, 180),
        }))
        const prompt = `You are a strict editorial filter for a curated Daily Digest.
Editorial Scope Brief:
"""${editorialBrief.slice(0, 900)}"""

Evaluate each Liked YouTube video below and return STRICT JSON:
{ "inScopeIds": ["videoId1", "videoId2"] }

Include ONLY videos that genuinely match the Editorial Scope Brief above. Exclude unrelated music, comedy, gaming, sports, routine politics, or off-topic videos.

Videos:
${JSON.stringify(compact)}`

        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: {
                temperature: 0.1,
                maxOutputTokens: 2048,
                responseMimeType: 'application/json',
              },
            }),
            signal: AbortSignal.timeout(20_000),
          },
        )
        if (!res.ok) {
          for (const v of chunk) kept.add(v.videoId)
          return
        }
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
        }
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim()
        if (!text) {
          for (const v of chunk) kept.add(v.videoId)
          return
        }
        const parsed = JSON.parse(text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim()) as {
          inScopeIds?: unknown
        }
        if (Array.isArray(parsed.inScopeIds)) {
          for (const id of parsed.inScopeIds) kept.add(String(id))
          return
        }
        for (const v of chunk) kept.add(v.videoId)
      } catch {
        for (const v of chunk) kept.add(v.videoId)
      }
    }),
  )

  return kept
}

const LCD_STOPWORDS = new Set([
  'video', 'videos', 'footage', 'caught', 'camera', 'clip', 'clips', 'watch', 'seen',
  'strange', 'mysterious', 'mystery', 'unexplained', 'real', 'caughtoncamera', 'viral',
  'tiktok', 'youtube', 'compilation', 'part', 'episode', 'full', 'interview', 'podcast',
  'documentary', 'official', 'new', 'latest', 'breaking', 'shocking', 'insane', 'crazy',
  'with', 'from', 'that', 'this', 'what', 'when', 'where', 'over', 'into', 'about', 'after',
  'before', 'under', 'their', 'there', 'they', 'were', 'have', 'been', 'more', 'most',
])

interface LcdOccurrence {
  postId: number | string
  postSlug: string
  postTitle: string
  videoId: string
  channelTitle: string
  publishedOn: string
  clipTitle: string
  startSec: number
  creatorHandle?: string | null
}

interface LcdCluster {
  key: string
  label: string
  earliestDate: string
  isLikelyOlderRecycled: boolean
  occurrences: LcdOccurrence[]
}

function extractLcdTokens(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]{4,}/g) || []).filter(
    (t) => !LCD_STOPWORDS.has(t) && !/^\d+$/.test(t),
  )
}

/**
 * Cross-video Least Common Denominator (LCD) detector:
 * Identifies specific episodes, eyewitness handles, or sighting cases appearing across
 * 2+ distinct YouTube videos in the portal's recent archive.
 */
async function computeCrossVideoLcdClusters(
  payload: Payload,
  tenantId: number,
): Promise<{ clusters: LcdCluster[]; countByVideoClip: Map<string, number> }> {
  const countByVideoClip = new Map<string, number>()
  try {
    const recent = await payload.find({
      collection: 'posts',
      where: {
        and: [
          { tenant: { equals: tenantId } },
          { sourceType: { equals: 'youtube' } },
          { _status: { equals: 'published' } },
        ],
      },
      sort: '-publishedOn',
      limit: 120,
      depth: 0,
      overrideAccess: true,
      select: {
        title: true,
        slug: true,
        publishedOn: true,
        sourceUrl: true,
        videoMeta: true,
        geo: true,
      },
    })

    const entries: Array<LcdOccurrence & { tokens: Set<string>; handleKey: string | null }> = []
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const doc of (recent.docs || []) as any[]) {
      const vm = (doc.videoMeta || {}) as PostVideoMeta
      if (vm.isDailyPrecis) continue
      const vid =
        vm.videoId ||
        (typeof doc.sourceUrl === 'string'
          ? (doc.sourceUrl.match(/[?&]v=([a-zA-Z0-9_-]{11})/) || [])[1] || String(doc.id)
          : String(doc.id))
      const clips = Array.isArray(vm.clips) && vm.clips.length > 0
        ? vm.clips
        : [{ title: String(doc.title || ''), startSec: vm.featuredStartSec || 0, summary: vm.hookSummary || '' }]

      for (const c of clips) {
        const handleRaw = (c.originalPoster || c.creatorHandle || '').trim().toLowerCase()
        const handleKey = handleRaw && handleRaw.length >= 3 ? handleRaw.replace(/^@/, '') : null
        const tokenSet = new Set(
          extractLcdTokens(`${c.title || ''} ${c.summary || ''} ${doc.geo?.locationName || ''}`),
        )
        if (!handleKey && tokenSet.size < 3) continue
        entries.push({
          postId: doc.id,
          postSlug: String(doc.slug || ''),
          postTitle: String(doc.title || ''),
          videoId: vid,
          channelTitle: String(vm.channelTitle || ''),
          publishedOn: String(doc.publishedOn || doc.createdAt || ''),
          clipTitle: String(c.title || doc.title || ''),
          startSec: Number(c.startSec || 0),
          creatorHandle: c.originalPoster || c.creatorHandle || null,
          tokens: tokenSet,
          handleKey,
        })
      }
    }

    // Group entries that share the same @handle OR >= 3 rare tokens across DIFFERENT videoIds
    const parent = entries.map((_, i) => i)
    const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x]!)))
    const union = (a: number, b: number) => {
      const ra = find(a)
      const rb = find(b)
      if (ra !== rb) parent[rb] = ra
    }

    for (let i = 0; i < entries.length; i++) {
      const a = entries[i]!
      for (let j = i + 1; j < entries.length; j++) {
        const b = entries[j]!
        if (a.videoId === b.videoId) continue
        if (a.handleKey && b.handleKey && a.handleKey === b.handleKey) {
          union(i, j)
          continue
        }
        let shared = 0
        for (const tok of a.tokens) {
          if (b.tokens.has(tok)) {
            shared++
            if (shared >= 3) break
          }
        }
        if (shared >= 3) union(i, j)
      }
    }

    const groups = new Map<number, typeof entries>()
    for (let i = 0; i < entries.length; i++) {
      const r = find(i)
      const g = groups.get(r) || []
      g.push(entries[i]!)
      groups.set(r, g)
    }

    const clusters: LcdCluster[] = []
    const oldCutoffMs = Date.now() - 14 * 86_400_000

    for (const g of groups.values()) {
      // Deduplicate to 1 representative occurrence per distinct videoId
      const byVid = new Map<string, (typeof entries)[number]>()
      for (const item of g) {
        if (!byVid.has(item.videoId)) byVid.set(item.videoId, item)
      }
      if (byVid.size < 2) continue

      const occs = Array.from(byVid.values()).sort(
        (a, b) => (Date.parse(a.publishedOn) || Infinity) - (Date.parse(b.publishedOn) || Infinity),
      )
      const earliest = occs[0]!
      const earliestMs = Date.parse(earliest.publishedOn)
      const earliestDate = Number.isFinite(earliestMs)
        ? new Date(earliestMs).toISOString().slice(0, 10)
        : 'Unknown'
      const isLikelyOlderRecycled =
        byVid.size >= 3 || (Number.isFinite(earliestMs) && earliestMs < oldCutoffMs)

      const handleTag = occs.find((o) => o.creatorHandle)?.creatorHandle
      const label = handleTag
        ? `${earliest.clipTitle} (${handleTag})`
        : earliest.clipTitle

      for (const item of g) {
        countByVideoClip.set(`${item.videoId}:${item.startSec}`, byVid.size)
      }

      clusters.push({
        key: `${earliest.videoId}-${earliest.startSec}`,
        label,
        earliestDate,
        isLikelyOlderRecycled,
        occurrences: occs.map((o) => ({
          postId: o.postId,
          postSlug: o.postSlug,
          postTitle: o.postTitle,
          videoId: o.videoId,
          channelTitle: o.channelTitle,
          publishedOn: o.publishedOn,
          clipTitle: o.clipTitle,
          startSec: o.startSec,
          creatorHandle: o.creatorHandle,
        })),
      })
    }

    clusters.sort((a, b) => b.occurrences.length - a.occurrences.length)
    return { clusters: clusters.slice(0, 15), countByVideoClip }
  } catch {
    return { clusters: [], countByVideoClip }
  }
}

const DISMISSED_ENTITY_ID = 'dismissed'
const DISMISSED_SETTING_KEY = 'videoIds'

export async function getDismissedVideoIds(
  payload: Payload,
  tenantId: number | string,
): Promise<Set<string>> {
  try {
    const arr = await getJsonSetting<string[]>(
      payload,
      { entityName: ENTITY_HARVESTER, entityId: DISMISSED_ENTITY_ID, tenantId: Number(tenantId) },
      DISMISSED_SETTING_KEY,
    )
    return new Set(Array.isArray(arr) ? arr.filter((x) => typeof x === 'string' && x.trim()) : [])
  } catch {
    return new Set()
  }
}

export async function dismissHarvesterVideoId(
  payload: Payload,
  tenantId: number | string,
  videoId: string,
): Promise<void> {
  const clean = (videoId || '').trim()
  if (!clean) return
  const set = await getDismissedVideoIds(payload, tenantId)
  set.add(clean)
  await setJsonSetting(
    payload,
    { entityName: ENTITY_HARVESTER, entityId: DISMISSED_ENTITY_ID, tenantId: Number(tenantId) },
    DISMISSED_SETTING_KEY,
    Array.from(set).slice(-2000),
    { isPrivate: false },
  )
}

export async function runVideoHarvesterForTenant(
  payload: Payload,
  tenantId: number | string,
  opts: {
    manual?: boolean
    dryRun?: boolean
    profileId?: string
    lookbackHours?: number
    fullSweep?: boolean
  } = {},
): Promise<HarvesterAuditReceipt> {
  const numTenantId = Number(tenantId)
  const runAt = new Date().toISOString()
  const baseConfig = await getHarvesterConfig(payload, numTenantId, opts.profileId)
  const overrideLookback =
    typeof opts.lookbackHours === 'number' && Number.isFinite(opts.lookbackHours)
      ? Math.max(6, Math.min(720, Math.round(opts.lookbackHours)))
      : null
  const config: HarvesterConfig = opts.fullSweep
    ? {
        ...baseConfig,
        lookbackHours: overrideLookback ?? Math.max(baseConfig.lookbackHours, 168),
        likedLookbackDays: Math.max(baseConfig.likedLookbackDays || 7, 7),
        maxVideosPerRun: Math.max(baseConfig.maxVideosPerRun, 100),
        maxPerChannelPerRun: Math.max(baseConfig.maxPerChannelPerRun, 15),
      }
    : overrideLookback != null
      ? { ...baseConfig, lookbackHours: overrideLookback }
      : baseConfig

  const safeProfileId = sanitizeHarvesterProfileId(opts.profileId ?? config.profileId)
  const isLikedMode = config.sourceMode === 'liked' || Boolean(config.includeLikedVideos)

  const errors: string[] = []
  const createdItems: HarvestedItemSummary[] = []
  let skippedDuplicates = 0
  let skippedDuration = 0
  let playlistAdded = 0
  let roadTripsFlagged = 0
  let likedScanned = 0
  let likedMatchedScope = 0

  const accessToken = await getValidYouTubeAccessToken(
    payload,
    numTenantId,
    config.sourceAccountKey || 'default',
  )
  const cutoffMs = Date.now() - config.lookbackHours * 3600_000

  // 1. Gather candidate video IDs cleanly by exclusive Source Mode:
  //    - 'liked': ONLY Liked Videos (all channels across YouTube, filtered strictly by Editorial Scope Brief + excludeKeywords)
  //    - 'channels': Configured Tracked Channels RSS + Topic Search Queries
  const candidateMap = new Map<
    string,
    { videoId: string; title: string; channelId: string; channelTitle: string; publishedAt: string; category: string }
  >()

  // Pre-load already-imported YouTube video IDs on this tenant in 1 fast query so
  // multi-page Liked sweeps never waste AI tokens or run-cap slots on already-imported videos.
  const existingVideoIds = new Set<string>()
  try {
    const existingPosts = await payload.find({
      collection: 'posts',
      where: {
        and: [
          { tenant: { equals: numTenantId } },
          { sourceType: { equals: 'youtube' } },
        ],
      },
      limit: 1000,
      depth: 0,
      overrideAccess: true,
      select: { sourceUrl: true, videoMeta: true },
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const doc of (existingPosts.docs || []) as any[]) {
      if (doc.videoMeta?.videoId) existingVideoIds.add(String(doc.videoMeta.videoId))
      if (typeof doc.sourceUrl === 'string') {
        const m = doc.sourceUrl.match(/(?:[?&]v=|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{11})/)
        if (m?.[1]) existingVideoIds.add(m[1])
      }
    }
  } catch {
    // Non-fatal: per-item check still runs as fallback
  }
  // Also merge permanently hidden/dismissed video IDs so hidden posts never re-sync
  const dismissedIds = await getDismissedVideoIds(payload, numTenantId)
  for (const id of dismissedIds) existingVideoIds.add(id)

  if (isLikedMode) {
    try {
      const liked = await fetchLikedYouTubeVideos(payload, numTenantId, {
        accountKey: config.sourceAccountKey || 'default',
        maxResults: config.likedScanDepth || 350,
        likedWithinDays: config.likedLookbackDays || 7,
      })
      likedScanned = liked.length
      if (liked.length > 0) {
        const unimportedLiked: LikedYouTubeVideoItem[] = []
        for (const item of liked) {
          if (existingVideoIds.has(item.videoId)) {
            skippedDuplicates++
          } else {
            unimportedLiked.push(item)
          }
        }
        if (unimportedLiked.length > 0) {
          const inScopeIds = await filterLikedVideosByEditorialBrief(
            unimportedLiked,
            config.editorialBrief,
          )
          for (const item of unimportedLiked) {
            if (!inScopeIds.has(item.videoId)) continue
            likedMatchedScope++
            if (!candidateMap.has(item.videoId)) {
              candidateMap.set(item.videoId, {
                videoId: item.videoId,
                title: item.title,
                channelId: item.channelId,
                channelTitle: item.channelTitle,
                // In Liked / Curated mode, use likedAt so freshly curated videos
                // immediately appear at the top of the chronological feed.
                publishedAt: item.likedAt || item.publishedAt || runAt,
                category: config.defaultCategory || config.precisCategoryName,
              })
            }
          }
        }
      }
    } catch (err) {
      errors.push(`liked-videos: ${err instanceof Error ? err.message : String(err)}`)
    }
  } else {
    for (const ch of config.channels) {
      try {
        const feed = await fetchYouTubeChannelFeed(ch.channelId, 8)
        for (const item of feed) {
          if (!item.videoId) continue
          const pubMs = item.publishedAt ? Date.parse(item.publishedAt) : Date.now()
          if (Number.isFinite(pubMs) && pubMs < cutoffMs) continue
          if (!candidateMap.has(item.videoId)) {
            candidateMap.set(item.videoId, {
              videoId: item.videoId,
              title: item.title,
              channelId: ch.channelId,
              channelTitle: ch.title || item.channelName || '',
              publishedAt: item.publishedAt || runAt,
              category: ch.category || config.defaultCategory,
            })
          }
        }
      } catch (err) {
        errors.push(`channel ${ch.channelId}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }

    const publishedAfterIso = new Date(cutoffMs).toISOString()
    for (const q of config.searchQueries.slice(0, 4)) {
      try {
        const hits = await searchYouTubeVideosApi(q, {
          accessToken,
          maxResults: 6,
          publishedAfterIso,
        })
        for (const hit of hits) {
          if (!candidateMap.has(hit.videoId)) {
            candidateMap.set(hit.videoId, {
              videoId: hit.videoId,
              title: hit.title,
              channelId: hit.channelId,
              channelTitle: hit.channelTitle,
              publishedAt: hit.publishedAt || runAt,
              category: config.defaultCategory,
            })
          }
        }
      } catch (err) {
        errors.push(`search "${q}": ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  // Filter out negative keywords; in Liked Videos mode preserve explicit curation order across all channels
  const excludeLower = config.excludeKeywords.map((k) => k.toLowerCase())
  const filteredCandidates = Array.from(candidateMap.values()).filter((c) => {
    const hay = `${c.title} ${c.channelTitle}`.toLowerCase()
    return !excludeLower.some((neg) => neg && hay.includes(neg))
  })
  const candidates = isLikedMode
    ? filteredCandidates
    : opts.fullSweep
      ? [...filteredCandidates].sort(
          (a, b) => (Date.parse(b.publishedAt || '') || 0) - (Date.parse(a.publishedAt || '') || 0),
        )
      : interleaveCandidatesRoundRobin(filteredCandidates, config.maxPerChannelPerRun)

  // 2. Batch-fetch video details (duration + full description) in 1 quota unit
  const detailsMap = await fetchYouTubeVideosBatch(
    candidates.map((c) => c.videoId),
    { accessToken },
  )

  // 3. Process up to `maxVideosPerRun` new videos (3-way concurrency for fast 7-day sweeps)
  const updatedPlaylists = { ...config.categoryPlaylists }
  let playlistsMutated = false

  const eligibleToProcess = candidates
    .filter((cand) => {
      if (existingVideoIds.has(cand.videoId)) {
        if (!isLikedMode) skippedDuplicates++
        return false
      }
      return true
    })
    .slice(0, config.maxVideosPerRun)

  const CONCURRENCY = 3
  for (let batchStart = 0; batchStart < eligibleToProcess.length; batchStart += CONCURRENCY) {
    const batch = eligibleToProcess.slice(batchStart, batchStart + CONCURRENCY)
    await Promise.all(
      batch.map(async (cand) => {
        const sourceUrl = `https://www.youtube.com/watch?v=${cand.videoId}`
        const existing = await payload.find({
          collection: 'posts',
          where: {
            and: [
              { tenant: { equals: numTenantId } },
              { sourceUrl: { contains: cand.videoId } },
            ],
          },
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })
        if ((existing.docs || []).length > 0) {
          skippedDuplicates++
          return
        }

        const detail = detailsMap.get(cand.videoId)
        const rawTitle = (detail?.title || cand.title || `YouTube Video ${cand.videoId}`).trim()
        const description = detail?.description || ''
        const durationSeconds = parseIsoDurationToSeconds(detail?.isoDuration)
        if (
          !isLikedMode &&
          config.maxDurationSeconds != null &&
          durationSeconds != null &&
          durationSeconds > config.maxDurationSeconds
        ) {
          skippedDuration++
          return
        }
        const durationLabel = formatDurationLabel(durationSeconds)
        const lengthBucket = classifyVideoLength(durationSeconds)
        if (lengthBucket === 'road-trip') roadTripsFlagged++

        // Fetch transcript (best-effort, non-fatal)
        let segments: TranscriptSegment[] = []
        let fullText = ''
        let wordCount = 0
        try {
          const tr = await fetchYouTubeTranscript(cand.videoId)
          if (tr && 'segments' in tr && Array.isArray(tr.segments) && tr.segments.length > 0) {
            segments = tr.segments
            fullText = tr.fullText
            wordCount = tr.wordCount
          }
        } catch {
          // Proceed without transcript
        }

        // AI framing + up to 30 sub-clip pointers + on-the-spot English translation + optional geo coordinates
        const frame = await analyzeVideoForClips({
          title: rawTitle,
          description,
          durationSeconds,
          segments,
          editorialBrief: config.editorialBrief,
        })
        const title = frame.englishTitle || rawTitle

        // Programmatically ensure & append to Unlisted YouTube Playlist for this category
        let playlistId: string | null = updatedPlaylists[cand.category] || null
        if (!opts.dryRun && config.autoManagePlaylists && accessToken) {
          const plRes = await ensureYouTubePlaylist(payload, {
            tenantId: numTenantId,
            title: cand.category,
            description: `Curated ${cand.category} playlist managed automatically by Angel OS.`,
            privacyStatus: config.playlistPrivacy,
            existingPlaylistId: playlistId,
          })
          if (plRes.ok && plRes.playlistId) {
            if (updatedPlaylists[cand.category] !== plRes.playlistId) {
              updatedPlaylists[cand.category] = plRes.playlistId
              playlistsMutated = true
            }
            playlistId = plRes.playlistId
            const addRes = await addVideoToYouTubePlaylist(payload, {
              tenantId: numTenantId,
              playlistId,
              videoId: cand.videoId,
            })
            if (addRes.ok && addRes.added) playlistAdded++
          }
        }

        const videoMeta: PostVideoMeta & {researchOrigin?:string} = {
          ...(numTenantId===46 && isLikedMode && safeProfileId==='default'?{researchOrigin:'liked/default'}:{}),
          videoId: cand.videoId,
          channelId: detail?.channelId || cand.channelId || null,
          channelTitle: detail?.channelTitle || cand.channelTitle || null,
          durationLabel,
          lengthBucket,
          featuredStartSec: frame.featuredStartSec,
          featuredEndSec: frame.featuredEndSec,
          hookSummary: frame.hookSummary,
          playlistId,
          harvestedAt: runAt,
          clips: frame.clips,
        }

        const categoryIds: Array<number | string> = []
        const primaryCatId = await ensureCategoryId(payload, numTenantId, cand.category)
        if (primaryCatId != null) categoryIds.push(primaryCatId)
        if (lengthBucket === 'road-trip') {
          const rtId = await ensureCategoryId(payload, numTenantId, 'Road Trips')
          if (rtId != null && !categoryIds.includes(rtId)) categoryIds.push(rtId)
        }

        const contentChildren: unknown[] = [
          lexicalHeading('h2', 'Framed Highlight'),
          lexicalParagraph([lexicalTextNode(frame.hookSummary)]),
        ]
        if (frame.clips.length > 0) {
          contentChildren.push(lexicalHeading('h3', `Indexed Sub-Clips & Timestamps (${frame.clips.length})`))
          for (const clip of frame.clips.slice(0, 30)) {
            const ts = formatTimestamp(clip.startSec) || '00:00'
            const platBadge =
              clip.platform && clip.platform !== 'youtube' ? ` [${clip.platform.toUpperCase()}]` : ''
            const handleBadge = clip.creatorHandle ? ` ${clip.creatorHandle}` : ''
            const rowNodes: unknown[] = [
              lexicalTextNode(`[${ts}] `, 1),
              lexicalTextNode(`${clip.title}${platBadge}${handleBadge}`),
            ]
            if (clip.summary) {
              rowNodes.push(lexicalTextNode(` — ${clip.summary}`))
            }
            if (clip.sourceUrl) {
              rowNodes.push(lexicalTextNode(' ('))
              rowNodes.push(lexicalLinkNode(clip.creatorHandle || 'Original Source', clip.sourceUrl))
              rowNodes.push(lexicalTextNode(')'))
            }
            contentChildren.push(lexicalParagraph(rowNodes))
          }
        }

        const layout: unknown[] = [buildContentBlock(contentChildren, 'harvester-framing')]
        if (segments.length > 0) {
          layout.push({
            blockType: 'transcript',
            heading: 'Full Video Transcript',
            videoUrl: sourceUrl,
            sourceLabel: 'YouTube Captions',
            language: 'en',
            defaultCollapsed: true,
            enableSearch: true,
            wordCount,
            durationLabel: durationLabel || undefined,
            fullText,
            segments,
          })
        }
        layout.push({ blockType: 'comments', heading: 'Comments' })

        const slug = `${slugify(title)}-${cand.videoId.toLowerCase().slice(0, 6)}`

        if (!opts.dryRun) {
          try {
            const created = await payload.create({
              collection: 'posts',
              data: {
                title,
                slug,
                tenant: numTenantId,
                _status: config.publishStatus,
                publishedOn: detail?.publishedAt || cand.publishedAt || runAt,
                sourceUrl,
                sourceType: 'youtube',
                durationSeconds: durationSeconds ?? undefined,
                videoMeta,
                categories: categoryIds,
                layout,
                meta: {
                  title: title.slice(0, 65),
                  description: frame.hookSummary.slice(0, 160),
                },
                ...(frame.geo
                  ? {
                      geo: {
                        latitude: frame.geo.latitude,
                        longitude: frame.geo.longitude,
                        locationName: frame.geo.locationName,
                        eventDate: frame.geo.eventDate,
                        category: frame.geo.category,
                      },
                    }
                  : {}),
              } as never,
              overrideAccess: true,
            })

            createdItems.push({
              postId: created.id,
              slug: String((created as { slug?: string }).slug || slug),
              title,
              videoId: cand.videoId,
              channelTitle: videoMeta.channelTitle || '',
              durationSeconds,
              durationLabel,
              lengthBucket,
              featuredStartSec: frame.featuredStartSec,
              hookSummary: frame.hookSummary,
              clipCount: frame.clips.length,
            })
          } catch (err) {
            errors.push(`create post ${cand.videoId}: ${err instanceof Error ? err.message : String(err)}`)
          }
        }
      }),
    )
  }

  if (playlistsMutated && !opts.dryRun) {
    await saveHarvesterConfig(payload, numTenantId, { categoryPlaylists: updatedPlaylists }, safeProfileId)
  }

  // 4. Cross-Video Multi-LCD Analysis + Above-the-Fold Daily Précis / Digest synthesis
  let precisPostId: number | string | null = null
  let precisPostSlug: string | null = null
  let lcdClustersFound = 0

  if (!opts.dryRun && config.generateDailyPrecis && createdItems.length > 0) {
    try {
      const { clusters: lcdClusters } = await computeCrossVideoLcdClusters(payload, numTenantId)
      lcdClustersFound = lcdClusters.length

      const dateStamp = runAt.slice(0, 10)
      const prettyDate = new Date(runAt).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
      const digestHeading =
        safeProfileId !== 'default' && config.profileName
          ? config.profileName
          : config.precisCategoryName || 'Daily Digest'
      const precisTitle = `${digestHeading} — ${prettyDate}`
      const precisSlug =
        safeProfileId === 'default'
          ? `daily-precis-${dateStamp}`
          : `daily-digest-${safeProfileId}-${dateStamp}`

      const precisCatId = await ensureCategoryId(payload, numTenantId, config.precisCategoryName)

      const introText = `Today's automated harvest indexed ${createdItems.length} new ${createdItems.length === 1 ? 'video' : 'videos'}${roadTripsFlagged > 0 ? ` (including ${roadTripsFlagged} 3h+ road-trip ${roadTripsFlagged === 1 ? 'broadcast' : 'broadcasts'})` : ''}${lcdClusters.length > 0 ? ` and flagged ${lcdClusters.length} recurring cross-video LCD ${lcdClusters.length === 1 ? 'episode' : 'episodes'}` : ''}. Jump straight to the framed highlights below:`

      const precisChildren: unknown[] = [
        lexicalHeading('h2', `Daily Briefing — ${prettyDate}`),
        lexicalParagraph([lexicalTextNode(introText)]),
      ]

      if (lcdClusters.length > 0) {
        precisChildren.push(
          lexicalHeading(
            'h2',
            `Recurring Sightings & Multi-Source LCDs (${lcdClusters.length})`,
          ),
        )
        precisChildren.push(
          lexicalParagraph([
            lexicalTextNode(
              'Episodes & sub-clips appearing across 2+ independent videos in the archive (3+ appearances or older earliest-upload dates often indicate recycled viral clips worth deep-tracing to the original witness):',
            ),
          ]),
        )
        for (const cl of lcdClusters.slice(0, 10)) {
          const ageFlag = cl.isLikelyOlderRecycled
            ? ` · Earliest upload ${cl.earliestDate} (likely older/recycled — candidate for origin trace)`
            : ` · First seen ${cl.earliestDate}`
          precisChildren.push(
            lexicalHeading(
              'h3',
              `${cl.label} [Seen in ${cl.occurrences.length} videos${ageFlag}]`,
            ),
          )
          const linkNodes: unknown[] = []
          cl.occurrences.slice(0, 5).forEach((occ, idx) => {
            if (idx > 0) linkNodes.push(lexicalTextNode(' · '))
            const href =
              occ.startSec > 0
                ? `/posts/${occ.postSlug}?t=${occ.startSec}`
                : `/posts/${occ.postSlug}`
            const chLabel = occ.channelTitle || occ.postTitle.slice(0, 32)
            linkNodes.push(
              lexicalLinkNode(
                `${chLabel} (${formatTimestamp(occ.startSec) || '00:00'})`,
                href,
              ),
            )
          })
          precisChildren.push(lexicalParagraph(linkNodes))
        }
        precisChildren.push(lexicalHeading('h2', `All Newly Indexed Videos (${createdItems.length})`))
      }

      for (const item of createdItems) {
        const jumpPath =
          item.featuredStartSec > 0
            ? `/posts/${item.slug}?t=${item.featuredStartSec}`
            : `/posts/${item.slug}`
        const badgeParts: string[] = []
        if (item.durationLabel) badgeParts.push(item.durationLabel)
        if (item.lengthBucket === 'road-trip') badgeParts.push('Road Trip 3h+')
        if (item.clipCount > 0) badgeParts.push(`${item.clipCount} clips`)
        const badgeStr = badgeParts.length > 0 ? ` [${badgeParts.join(' · ')}]` : ''
        const jumpLabel =
          item.featuredStartSec > 0
            ? `Jump to ${formatTimestamp(item.featuredStartSec)}`
            : 'Watch Framed Clip'

        precisChildren.push(lexicalHeading('h3', `${item.title}${badgeStr}`))
        precisChildren.push(
          lexicalParagraph([
            lexicalTextNode(`${item.hookSummary} `),
            lexicalLinkNode(`${jumpLabel} →`, jumpPath),
          ]),
        )
      }

      const precisVideoMeta: PostVideoMeta = {
        isDailyPrecis: true,
        harvestedAt: runAt,
        hookSummary: introText,
        clips: createdItems.map((it) => ({
          title: it.title,
          startSec: it.featuredStartSec,
          summary: it.hookSummary,
          sourceUrl: `/posts/${it.slug}${it.featuredStartSec > 0 ? `?t=${it.featuredStartSec}` : ''}`,
          platform: 'youtube',
        })),
      }

      const existingPrecis = await payload.find({
        collection: 'posts',
        where: {
          and: [
            { tenant: { equals: numTenantId } },
            { slug: { equals: precisSlug } },
          ],
        },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })

      // Auto-generate an editorial R2 cover image for the Daily Précis if it lacks one
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const existingDoc = existingPrecis.docs?.[0] as any
      let precisMediaId: number | string | null =
        existingDoc?.meta?.image ?? existingDoc?.hero?.media ?? null

      if (!precisMediaId) {
        try {
          const leadTopics = createdItems
            .slice(0, 3)
            .map((it) => it.title)
            .join('; ')
          const coverGen = await generateImage(
            {
              prompt: `Editorial widescreen header illustration for "${precisTitle}". Themes: ${leadTopics}. Moody night sky over horizon with subtle luminous aerial anomaly and atmospheric radar aesthetic.`,
              autoUpload: true,
              tenantId: numTenantId,
              enhancementContext: {
                brandStyle:
                  'cinematic 16:9 editorial journalism photography, moody deep slate & sky-blue palette, no text, no watermarks',
              },
            },
            payload,
          )
          if (coverGen.success && coverGen.mediaId) {
            precisMediaId = coverGen.mediaId
          }
        } catch (imgErr) {
          logCaughtError('video-harvester/precis-cover-image', imgErr)
        }
      }

      const precisData = {
        title: precisTitle,
        slug: precisSlug,
        tenant: numTenantId,
        _status: config.publishStatus,
        publishedOn: runAt,
        sourceType: 'manual' as const,
        videoMeta: precisVideoMeta,
        categories: precisCatId != null ? [precisCatId] : [],
        relatedPosts: createdItems.map((it) => it.postId),
        layout: [
          buildContentBlock(precisChildren, 'daily-precis-body'),
          { blockType: 'comments', heading: 'Comments' },
        ],
        ...(precisMediaId
          ? {
              hero: {
                type: 'mediumImpact',
                media: precisMediaId,
              },
            }
          : {}),
        meta: {
          title: precisTitle,
          description: introText.slice(0, 160),
          ...(precisMediaId ? { image: precisMediaId } : {}),
        },
      }

      if (existingPrecis.docs?.[0]?.id != null) {
        const updated = await payload.update({
          collection: 'posts',
          id: existingPrecis.docs[0].id,
          data: precisData as never,
          overrideAccess: true,
        })
        precisPostId = updated.id
        precisPostSlug = precisSlug
      } else {
        const createdPrecis = await payload.create({
          collection: 'posts',
          data: precisData as never,
          overrideAccess: true,
        })
        precisPostId = createdPrecis.id
        precisPostSlug = precisSlug
      }

      // Post 1 clean Daily Précis card to the community channel (#uap-wire)
      if (config.communityChannelSlug) {
        const bulletLines = createdItems
          .slice(0, 6)
          .map((it) => {
            const dur = it.durationLabel ? ` \`${it.durationLabel}\`` : ''
            const rt = it.lengthBucket === 'road-trip' ? ' *(Road Trip 3h+)*' : ''
            const tParam = it.featuredStartSec > 0 ? `?t=${it.featuredStartSec}` : ''
            return `• **${it.title}**${dur}${rt} — [Jump to highlight](/posts/${it.slug}${tParam})`
          })
          .join('\n')

        await postToTenantSpaceChannel(payload, {
          tenantId: numTenantId,
          channelSlug: config.communityChannelSlug,
          channelName: 'UAP Wire',
          channelDescription: 'Daily curated UAP Précis briefings & community clip discussion',
          markdownText: `🛸 **${precisTitle}**\n${introText}\n\n${bulletLines}\n\n[Read full Daily Précis →](/posts/${precisSlug})`,
          actionData: {
            type: 'daily_precis_published',
            precisPostId,
            precisPostSlug,
            count: createdItems.length,
          },
          messageType: 'announcement',
        })
      }
    } catch (err) {
      errors.push(`daily-precis: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  // 5. Build & persist single-receipt Audit Log (posted to #harvester-log)
  const status: HarvesterAuditReceipt['status'] =
    errors.length === 0 ? 'SUCCESS' : createdItems.length > 0 ? 'PARTIAL' : 'FAILED'

  const summary = isLikedMode
    ? `Liked Videos: scanned ${likedScanned} → ${likedMatchedScope} new in-scope → +${createdItems.length} Posts${roadTripsFlagged > 0 ? ` (${roadTripsFlagged} 3h+)` : ''}${lcdClustersFound > 0 ? ` · ${lcdClustersFound} LCD clusters` : ''} · ${skippedDuplicates} already imported${precisPostSlug ? ` · Digest /posts/${precisPostSlug}` : ''}${errors.length > 0 ? ` · ${errors.length} errors` : ''}`
    : `Tracked Channels: ${candidates.length} candidates → +${createdItems.length} new Posts${roadTripsFlagged > 0 ? ` (${roadTripsFlagged} 3h+)` : ''}${lcdClustersFound > 0 ? ` · ${lcdClustersFound} LCD clusters` : ''} · ${skippedDuplicates} already imported${skippedDuration > 0 ? ` · ${skippedDuration} over duration cap` : ''}${precisPostSlug ? ` · Digest /posts/${precisPostSlug}` : ''}${errors.length > 0 ? ` · ${errors.length} errors` : ''}`

  const receipt: HarvesterAuditReceipt = {
    runAt,
    tenantId: numTenantId,
    profileId: safeProfileId,
    sourceMode: isLikedMode ? 'liked' : 'channels',
    status,
    action: opts.manual ? 'manual-harvest' : 'daily-harvest',
    summary,
    polledCandidates: candidates.length,
    ...(isLikedMode ? { likedScanned, likedMatchedScope } : {}),
    createdPosts: createdItems.length,
    skippedDuplicates,
    ...(skippedDuration > 0 ? { skippedDuration } : {}),
    ...(lcdClustersFound > 0 ? { lcdClustersFound } : {}),
    playlistAdded,
    roadTripsFlagged,
    precisPostId,
    precisPostSlug,
    createdPostSlugs: createdItems.map((it) => it.slug),
    errors,
  }

  if (!opts.dryRun) {
    const profileReceiptKey = receiptSettingKey(safeProfileId)
    await setJsonSetting(
      payload,
      { entityName: ENTITY_HARVESTER, entityId: ENTITY_CONFIG_ID, tenantId: numTenantId },
      profileReceiptKey,
      receipt,
      { isPrivate: false },
    ).catch(() => {})
    if (profileReceiptKey !== SETTING_LAST_RECEIPT) {
      await setJsonSetting(
        payload,
        { entityName: ENTITY_HARVESTER, entityId: ENTITY_CONFIG_ID, tenantId: numTenantId },
        SETTING_LAST_RECEIPT,
        receipt,
        { isPrivate: false },
      ).catch(() => {})
    }

    if (config.auditChannelSlug) {
      const icon = status === 'SUCCESS' ? '✅' : status === 'PARTIAL' ? '⚠️' : '❌'
      await postToTenantSpaceChannel(payload, {
        tenantId: numTenantId,
        channelSlug: config.auditChannelSlug,
        channelName: 'Harvester Log',
        channelDescription: 'Single-receipt audit trail for automated YouTube harvester & playlist runs',
        markdownText: `${icon} **Video Harvester (${status})** — ${summary}`,
        actionData: {
          type: 'harvester_audit_receipt',
          ...receipt,
        },
        messageType: 'system',
      })
    }
  }

  return receipt
}

export interface TracedClipSummary {
  clipIndex: number
  timestamp: string
  title: string
  platform: VideoClipPointer['platform']
  creatorHandle?: string | null
  originalPoster?: string | null
  originalUrl?: string | null
  firstSeenDate?: string | null
  lcdCount?: number | null
  provenanceNote?: string | null
}

export async function tracePostClipOrigins(
  payload: Payload,
  params: {
    tenantId: number
    postId?: number
    slug?: string
    clipIndex?: number
  },
): Promise<{
  ok: boolean
  error?: string
  postId?: number | string
  postSlug?: string
  postTitle?: string
  tracedCount: number
  lcdMatches: number
  clips: TracedClipSummary[]
}> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let doc: any = null
    if (params.postId != null) {
      doc = await payload.findByID({
        collection: 'posts',
        id: params.postId,
        depth: 0,
        overrideAccess: true,
      })
    } else if (params.slug) {
      const found = await payload.find({
        collection: 'posts',
        where: {
          and: [
            { tenant: { equals: params.tenantId } },
            { slug: { equals: params.slug } },
          ],
        },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
      doc = found.docs?.[0] ?? null
    } else {
      const latest = await payload.find({
        collection: 'posts',
        where: {
          and: [
            { tenant: { equals: params.tenantId } },
            { sourceType: { equals: 'youtube' } },
          ],
        },
        sort: '-publishedOn',
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
      doc = latest.docs?.[0] ?? null
    }

    if (!doc) {
      return { ok: false, error: 'Target video post not found on this portal.', tracedCount: 0, lcdMatches: 0, clips: [] }
    }

    const vm = (doc.videoMeta && typeof doc.videoMeta === 'object' ? doc.videoMeta : {}) as PostVideoMeta
    const layoutBlocks = Array.isArray(doc.layout)
      ? (doc.layout as Array<{ blockType?: string; segments?: TranscriptSegment[]; fullText?: string }>)
      : []
    const transcriptBlock = layoutBlocks.find((b) => b?.blockType === 'transcript')
    const segments: TranscriptSegment[] = Array.isArray(transcriptBlock?.segments)
      ? transcriptBlock!.segments!
      : []

    let existingClips: VideoClipPointer[] = Array.isArray(vm.clips) ? [...vm.clips] : []
    if (existingClips.length === 0) {
      const framed = await analyzeVideoForClips({
        title: String(doc.title || ''),
        description: String(doc.meta?.description || ''),
        durationSeconds: typeof doc.durationSeconds === 'number' ? doc.durationSeconds : null,
        segments,
        editorialBrief: 'Index every distinct sub-clip, eyewitness account, TikTok/IG/Reddit source, and timestamp.',
      })
      existingClips = framed.clips
    }

    if (existingClips.length === 0) {
      return {
        ok: false,
        error: 'No timestamped sub-clips or transcript segments available to trace on this post.',
        tracedCount: 0,
        lcdMatches: 0,
        clips: [],
      }
    }

    const { countByVideoClip } = await computeCrossVideoLcdClusters(payload, params.tenantId)
    const videoId =
      vm.videoId ||
      (typeof doc.sourceUrl === 'string'
        ? (doc.sourceUrl.match(/[?&]v=([a-zA-Z0-9_-]{11})/) || [])[1] || ''
        : '')

    const indicesToTrace =
      params.clipIndex != null && params.clipIndex >= 0 && params.clipIndex < existingClips.length
        ? [params.clipIndex]
        : existingClips.map((_, idx) => idx)

    // Gather transcript windows around each sub-clip for spoken attribution / watermark / date clues
    const clipPayloads = indicesToTrace.map((idx) => {
      const c = existingClips[idx]!
      const windowEnd = c.endSec ?? existingClips[idx + 1]?.startSec ?? c.startSec + 180
      const excerpt = segments
        .filter((s) => s.startSec >= Math.max(0, c.startSec - 10) && s.startSec <= windowEnd)
        .map((s) => s.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .slice(0, 550)
      return {
        clipIndex: idx,
        startSec: c.startSec,
        title: c.title,
        existingHandle: c.creatorHandle || null,
        existingPlatform: c.platform || null,
        existingUrl: c.sourceUrl || null,
        summary: c.summary || '',
        transcriptExcerpt: excerpt,
      }
    })

    const apiKey = process.env.GOOGLE_AI_API_KEY
    if (apiKey && clipPayloads.length > 0) {
      try {
        const model = process.env.GOOGLE_MODEL || 'gemini-2.5-flash'
        const prompt = [
          'You are an investigative open-source intelligence (OSINT) provenance researcher tracing sub-clips inside a YouTube compilation back to their ORIGINAL poster, platform (TikTok, Instagram, Reddit, X, or YouTube), and earliest sighting date.',
          `Compilation Video: "${doc.title}" (${doc.sourceUrl || ''})`,
          'For each sub-clip below, inspect spoken host credits ("posted by...", "user @...", "on Reddit r/..."), locations, witness names, and viral case history.',
          'Return STRICT JSON (no markdown fences):',
          '{ "traced": [{ "clipIndex": number, "platform": "tiktok"|"instagram"|"reddit"|"x"|"youtube"|"other", "originalPoster": "@handle, u/username, or witness name (or null if genuinely unknown)", "searchQuery": "concise query to locate earliest upload", "firstSeenDate": "YYYY-MM-DD or YYYY-MM or YYYY if known, else null", "provenanceNote": "1 concise sentence explaining original source, location, or repost context" }] }',
          `Sub-Clips:\n${JSON.stringify(clipPayloads)}`,
        ].join('\n')

        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              generationConfig: { temperature: 0.15, responseMimeType: 'application/json' },
            }),
            signal: AbortSignal.timeout(25_000),
          },
        )
        if (res.ok) {
          const json = (await res.json()) as {
            candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
          }
          const raw = json.candidates?.[0]?.content?.parts?.[0]?.text || ''
          const parsed = JSON.parse(raw.replace(/^```json\s*|\s*```$/g, '').trim()) as {
            traced?: Array<Record<string, unknown>>
          }
          if (Array.isArray(parsed.traced)) {
            for (const item of parsed.traced) {
              const idx = Number(item.clipIndex)
              if (!Number.isFinite(idx) || !existingClips[idx]) continue
              const cur = existingClips[idx]!
              const plat =
                item.platform === 'tiktok' ||
                item.platform === 'instagram' ||
                item.platform === 'reddit' ||
                item.platform === 'x' ||
                item.platform === 'youtube' ||
                item.platform === 'other'
                  ? item.platform
                  : cur.platform || 'other'
              const poster =
                typeof item.originalPoster === 'string' && item.originalPoster.trim()
                  ? item.originalPoster.trim()
                  : cur.originalPoster || cur.creatorHandle || null

              // Build direct profile / search provenance link when no explicit sourceUrl exists yet
              let resolvedUrl = cur.originalUrl || cur.sourceUrl || null
              if (!resolvedUrl && poster) {
                const cleanHandle = poster.replace(/^@/, '').replace(/^u\//, '')
                if (plat === 'tiktok' && /^[a-zA-Z0-9._-]+$/.test(cleanHandle)) {
                  resolvedUrl = `https://www.tiktok.com/@${cleanHandle}`
                } else if (plat === 'instagram' && /^[a-zA-Z0-9._-]+$/.test(cleanHandle)) {
                  resolvedUrl = `https://www.instagram.com/${cleanHandle}/`
                } else if (plat === 'reddit' && /^r\/[a-zA-Z0-9_]+$/i.test(poster)) {
                  resolvedUrl = `https://www.reddit.com/${poster}/`
                } else if (plat === 'x' && /^[a-zA-Z0-9_]+$/.test(cleanHandle)) {
                  resolvedUrl = `https://x.com/${cleanHandle}`
                }
              }

              existingClips[idx] = {
                ...cur,
                platform: plat,
                originalPoster: poster,
                ...(poster && !cur.creatorHandle ? { creatorHandle: poster } : {}),
                ...(resolvedUrl ? { originalUrl: resolvedUrl } : {}),
                firstSeenDate:
                  typeof item.firstSeenDate === 'string' && item.firstSeenDate.trim()
                    ? item.firstSeenDate.trim()
                    : cur.firstSeenDate || null,
                provenanceNote:
                  typeof item.provenanceNote === 'string' && item.provenanceNote.trim()
                    ? item.provenanceNote.trim().slice(0, 220)
                    : cur.provenanceNote || null,
              }
            }
          }
        }
      } catch {
        // Proceed with deterministic LCD + handle extraction
      }
    }

    let lcdMatches = 0
    for (let i = 0; i < existingClips.length; i++) {
      const c = existingClips[i]!
      const lcd = videoId ? countByVideoClip.get(`${videoId}:${c.startSec}`) : undefined
      if (lcd && lcd > 1) {
        lcdMatches++
        existingClips[i] = { ...c, lcdCount: lcd }
      }
    }

    await payload.update({
      collection: 'posts',
      id: doc.id,
      data: {
        videoMeta: {
          ...vm,
          clips: existingClips,
        },
      } as never,
      context: { skipAutoCover: true },
      overrideAccess: true,
    })

    const summaryClips: TracedClipSummary[] = indicesToTrace.map((idx) => {
      const c = existingClips[idx]!
      return {
        clipIndex: idx,
        timestamp: formatTimestamp(c.startSec) || '00:00',
        title: c.title,
        platform: c.platform ?? null,
        creatorHandle: c.creatorHandle ?? null,
        originalPoster: c.originalPoster ?? null,
        originalUrl: c.originalUrl || c.sourceUrl || null,
        firstSeenDate: c.firstSeenDate ?? null,
        lcdCount: c.lcdCount ?? null,
        provenanceNote: c.provenanceNote ?? null,
      }
    })

    return {
      ok: true,
      postId: doc.id,
      postSlug: String(doc.slug || ''),
      postTitle: String(doc.title || ''),
      tracedCount: summaryClips.length,
      lcdMatches,
      clips: summaryClips,
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      tracedCount: 0,
      lcdMatches: 0,
      clips: [],
    }
  }
}
