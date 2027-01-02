/**
 * YouTube Data API v3 OAuth Token Store & Reciprocal Description Writeback
 *
 * Zero Postgres schema migrations: stores per-tenant YouTube OAuth refresh tokens
 * encrypted with AES-256-GCM inside SettingService (`YouTubeOAuth / channel`).
 *
 * Powers:
 *   1. Reciprocal Description & Chapter Sync (`PUT youtube/v3/videos?part=snippet`)
 *      pushing Angel OS transcript-derived summaries & `00:00` chapters back to YouTube.
 *   2. Clearwater Step 2 foundation (authenticated `youtube.force-ssl` access for
 *      private uploads & captions).
 */
import type { Payload } from 'payload'

import { getJsonSetting, setJsonSetting } from '@/services/SettingService'
import { encrypt, safeDecrypt } from '@/utilities/encryption'
import {
  countTranscriptWords,
  deriveDurationLabel,
  type TranscriptSegment,
} from '@/utilities/transcriptUtils'

export const YOUTUBE_OAUTH_SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl'

const ENTITY_YT = 'YouTubeOAuth'
const ENTITY_YT_ID = 'channel'
const SETTING_YT = 'tokens'
const SETTING_YT_ACCOUNTS_INDEX = 'accounts_index'

export interface YouTubeAccountSummary extends YouTubeConnectionStatus {
  accountKey: string
}

export interface LikedYouTubeVideoItem {
  videoId: string
  title: string
  description: string
  channelId: string
  channelTitle: string
  publishedAt: string
  /** Exact timestamp the user clicked Like when fetched from the LL Likes playlist */
  likedAt?: string
  isoDuration?: string
}

export function sanitizeYouTubeAccountKey(raw?: string | null): string {
  if (!raw || !raw.trim() || raw.trim().toLowerCase() === 'default') return 'default'
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return slug || 'default'
}

function tokenSettingName(accountKey?: string | null): string {
  const safe = sanitizeYouTubeAccountKey(accountKey)
  return safe === 'default' ? SETTING_YT : `${SETTING_YT}:${safe}`
}

export interface StoredYouTubeOAuth {
  connected: boolean
  refreshTokenEnc: string
  accessTokenEnc?: string
  expiresAt?: string
  connectedEmail?: string
  channelId?: string
  channelTitle?: string
  connectedAt: string
  updatedAt: string
}

export interface YouTubeConnectionStatus {
  connected: boolean
  connectedEmail?: string
  channelId?: string
  channelTitle?: string
  connectedAt?: string
}

/**
 * Guard: returns true if a YouTube description already contains `00:00` chapter
 * timestamps so automatic writeback never overwrites hand-crafted chapters.
 */
export function hasExistingYouTubeChapters(description: string | null | undefined): boolean {
  if (!description) return false
  return /(?:^|\n)\s*0?0:00\s+\S/.test(description)
}

export async function saveYouTubeOAuthTokens(
  payload: Payload,
  tenantId: number | string,
  data: {
    refreshToken: string
    accessToken?: string
    expiresInSec?: number
    connectedEmail?: string
    channelId?: string
    channelTitle?: string
    accountKey?: string | null
  },
): Promise<YouTubeConnectionStatus> {
  const safeKey = sanitizeYouTubeAccountKey(data.accountKey)
  const nowIso = new Date().toISOString()
  const expiresAt = data.expiresInSec
    ? new Date(Date.now() + Math.max(60, data.expiresInSec - 60) * 1000).toISOString()
    : undefined

  const record: StoredYouTubeOAuth = {
    connected: true,
    refreshTokenEnc: encrypt(data.refreshToken),
    ...(data.accessToken ? { accessTokenEnc: encrypt(data.accessToken) } : {}),
    ...(expiresAt ? { expiresAt } : {}),
    ...(data.connectedEmail ? { connectedEmail: data.connectedEmail } : {}),
    ...(data.channelId ? { channelId: data.channelId } : {}),
    ...(data.channelTitle ? { channelTitle: data.channelTitle } : {}),
    connectedAt: nowIso,
    updatedAt: nowIso,
  }

  await setJsonSetting(
    payload,
    { entityName: ENTITY_YT, entityId: ENTITY_YT_ID, tenantId: Number(tenantId) },
    tokenSettingName(safeKey),
    record,
    { isPrivate: true },
  )

  const existingIndex =
    (await getJsonSetting<string[]>(
      payload,
      { entityName: ENTITY_YT, entityId: ENTITY_YT_ID, tenantId: Number(tenantId) },
      SETTING_YT_ACCOUNTS_INDEX,
    ).catch(() => null)) || ['default']
  if (!existingIndex.includes(safeKey)) {
    const nextIndex = Array.from(new Set(['default', ...existingIndex, safeKey]))
    await setJsonSetting(
      payload,
      { entityName: ENTITY_YT, entityId: ENTITY_YT_ID, tenantId: Number(tenantId) },
      SETTING_YT_ACCOUNTS_INDEX,
      nextIndex,
      { isPrivate: false },
    ).catch(() => {})
  }

  return {
    connected: true,
    connectedEmail: record.connectedEmail,
    channelId: record.channelId,
    channelTitle: record.channelTitle,
    connectedAt: record.connectedAt,
  }
}

export async function listYouTubeAccounts(
  payload: Payload,
  tenantId: number | string,
): Promise<YouTubeAccountSummary[]> {
  try {
    const index =
      (await getJsonSetting<string[]>(
        payload,
        { entityName: ENTITY_YT, entityId: ENTITY_YT_ID, tenantId: Number(tenantId) },
        SETTING_YT_ACCOUNTS_INDEX,
      ).catch(() => null)) || ['default']
    const keys = Array.from(new Set(['default', ...index.map((k) => sanitizeYouTubeAccountKey(k))]))
    const out: YouTubeAccountSummary[] = []
    for (const k of keys) {
      const st = await getYouTubeConnectionStatus(payload, tenantId, k)
      if (st.connected || k === 'default') {
        out.push({ accountKey: k, ...st })
      }
    }
    return out
  } catch {
    return []
  }
}

export async function getYouTubeConnectionStatus(
  payload: Payload,
  tenantId: number | string,
  accountKey?: string | null,
): Promise<YouTubeConnectionStatus> {
  try {
    const raw = await getJsonSetting<StoredYouTubeOAuth>(
      payload,
      { entityName: ENTITY_YT, entityId: ENTITY_YT_ID, tenantId: Number(tenantId) },
      tokenSettingName(accountKey),
    )
    if (!raw?.connected || !raw.refreshTokenEnc) return { connected: false }
    return {
      connected: true,
      connectedEmail: raw.connectedEmail,
      channelId: raw.channelId,
      channelTitle: raw.channelTitle,
      connectedAt: raw.connectedAt,
    }
  } catch {
    return { connected: false }
  }
}

/**
 * Returns a fresh YouTube OAuth2 access token for `tenantId` (and optional `accountKey`),
 * refreshing via `oauth2.googleapis.com/token` whenever expired. Returns `null` if not connected.
 */
export async function getValidYouTubeAccessToken(
  payload: Payload,
  tenantId: number | string,
  accountKey?: string | null,
): Promise<string | null> {
  const clientId = process.env.GOOGLE_CLIENT_ID
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET
  if (!clientId || !clientSecret) return null

  const settingKey = tokenSettingName(accountKey)
  const stored = await getJsonSetting<StoredYouTubeOAuth>(
    payload,
    { entityName: ENTITY_YT, entityId: ENTITY_YT_ID, tenantId: Number(tenantId) },
    settingKey,
  ).catch(() => null)

  if (!stored?.connected || !stored.refreshTokenEnc) return null

  // Reuse cached access token if still valid with >60s margin
  if (stored.accessTokenEnc && stored.expiresAt) {
    const expMs = Date.parse(stored.expiresAt)
    if (Number.isFinite(expMs) && expMs - Date.now() > 60_000) {
      const dec = safeDecrypt(stored.accessTokenEnc)
      if (dec) return dec
    }
  }

  const refreshToken = safeDecrypt(stored.refreshTokenEnc)
  if (!refreshToken) return null

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
    signal: AbortSignal.timeout(12_000),
  })

  if (!res.ok) return null
  const json = (await res.json()) as { access_token?: string; expires_in?: number }
  if (!json.access_token) return null

  const updated: StoredYouTubeOAuth = {
    ...stored,
    accessTokenEnc: encrypt(json.access_token),
    expiresAt: new Date(Date.now() + Math.max(60, (json.expires_in || 3600) - 60) * 1000).toISOString(),
    updatedAt: new Date().toISOString(),
  }
  await setJsonSetting(
    payload,
    { entityName: ENTITY_YT, entityId: ENTITY_YT_ID, tenantId: Number(tenantId) },
    settingKey,
    updated,
    { isPrivate: true },
  ).catch(() => {})

  return json.access_token
}

/**
 * Fetch the authenticated YouTube account's Liked Videos across multiple pages
 * (`nextPageToken`, up to 600 videos = 12 quota units).
 *
 * Strategy:
 *   1. First tries `playlistItems.list(playlistId='LL')` where `snippet.publishedAt`
 *      is the EXACT timestamp the user clicked Like — stopping cleanly once `likedWithinDays`
 *      (e.g. 7 days) is reached, then batch-hydrating `isoDuration` via `videos.list`.
 *   2. Falls back seamlessly to multi-page `videos.list(myRating=like)` whenever `LL`
 *      is unavailable on Brand/Workspace accounts.
 */
export async function fetchLikedYouTubeVideos(
  payload: Payload,
  tenantId: number | string,
  opts?: { accountKey?: string | null; maxResults?: number; likedWithinDays?: number | null; researchArchive?: boolean },
): Promise<LikedYouTubeVideoItem[]> {
  const token = await getValidYouTubeAccessToken(payload, tenantId, opts?.accountKey)
  if (!token) {
    throw new Error(
      `No connected YouTube OAuth token for account "${opts?.accountKey || 'default'}" on this portal.`,
    )
  }

  const targetMax = Math.max(1, Math.min(opts?.researchArchive && Number(tenantId)===46 ? 5000 : 600, opts?.maxResults ?? 350))
  const cutoffMs =
    opts?.likedWithinDays && opts.likedWithinDays > 0
      ? Date.now() - opts.likedWithinDays * 86_400_000
      : null

  // 1. Try 'LL' playlist first for exact Like-timestamp cutoff
  try {
    const llItems: Array<{
      videoId: string
      title: string
      description: string
      channelId: string
      channelTitle: string
      likedAt: string
      videoPublishedAt?: string
    }> = []
    let pageToken: string | undefined
    let hitCutoff = false
    let llSupported = true

    while (llItems.length < targetMax && !hitCutoff) {
      const pageSize = Math.min(50, targetMax - llItems.length)
      const sp = new URLSearchParams({
        part: 'snippet,contentDetails',
        playlistId: 'LL',
        maxResults: String(pageSize),
      })
      if (pageToken) sp.set('pageToken', pageToken)

      const llRes = await fetch(
        `https://www.googleapis.com/youtube/v3/playlistItems?${sp.toString()}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(15_000),
        },
      )
      if (!llRes.ok) {
        llSupported = false
        break
      }
      const llJson = (await llRes.json()) as {
        nextPageToken?: string
        items?: Array<{
          snippet?: {
            publishedAt?: string
            title?: string
            description?: string
            videoOwnerChannelId?: string
            videoOwnerChannelTitle?: string
            resourceId?: { videoId?: string }
          }
          contentDetails?: {
            videoId?: string
            videoPublishedAt?: string
          }
        }>
      }
      const batch = llJson.items || []
      if (batch.length === 0) break

      for (const it of batch) {
        const vid = it.contentDetails?.videoId || it.snippet?.resourceId?.videoId
        if (!vid) continue
        const title = String(it.snippet?.title || '')
        if (title === 'Private video' || title === 'Deleted video') continue
        const likedAt = String(it.snippet?.publishedAt || new Date().toISOString())
        if (cutoffMs != null) {
          const likedMs = Date.parse(likedAt)
          if (Number.isFinite(likedMs) && likedMs < cutoffMs) {
            hitCutoff = true
            break
          }
        }
        llItems.push({
          videoId: String(vid),
          title: title || 'Untitled Video',
          description: String(it.snippet?.description || ''),
          channelId: String(it.snippet?.videoOwnerChannelId || ''),
          channelTitle: String(it.snippet?.videoOwnerChannelTitle || ''),
          likedAt,
          videoPublishedAt: it.contentDetails?.videoPublishedAt,
        })
        if (llItems.length >= targetMax) break
      }

      if (!llJson.nextPageToken || hitCutoff) break
      pageToken = llJson.nextPageToken
    }

    if (llSupported && llItems.length > 0) {
      const details = await fetchYouTubeVideosBatch(
        llItems.map((i) => i.videoId),
        { accessToken: token },
      )
      return llItems.map((i) => {
        const d = details.get(i.videoId)
        return {
          videoId: i.videoId,
          title: d?.title || i.title,
          description: d?.description || i.description,
          channelId: d?.channelId || i.channelId,
          channelTitle: d?.channelTitle || i.channelTitle,
          publishedAt: d?.publishedAt || i.videoPublishedAt || i.likedAt,
          likedAt: i.likedAt,
          isoDuration: d?.isoDuration ?? undefined,
        }
      })
    }
  } catch {
    // Fall through cleanly to multi-page videos.list(myRating=like)
  }

  // 2. Fallback: Multi-page videos.list(myRating=like) in reverse-chronological Like order
  const collected: LikedYouTubeVideoItem[] = []
  let nextPageToken: string | undefined

  while (collected.length < targetMax) {
    const pageSize = Math.min(50, targetMax - collected.length)
    const sp = new URLSearchParams({
      part: 'snippet,contentDetails',
      myRating: 'like',
      maxResults: String(pageSize),
    })
    if (nextPageToken) sp.set('pageToken', nextPageToken)

    const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?${sp.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) {
      if (collected.length > 0 && !opts?.researchArchive) break
      const errTxt = await res.text().catch(() => '')
      throw new Error(`YouTube videos.list(myRating=like) HTTP ${res.status}: ${errTxt.slice(0, 180)}`)
    }
    const json = (await res.json()) as {
      nextPageToken?: string
      items?: Array<{
        id?: string
        snippet?: {
          title?: string
          description?: string
          channelId?: string
          channelTitle?: string
          publishedAt?: string
        }
        contentDetails?: { duration?: string }
      }>
    }
    const items = json.items || []
    if (items.length === 0) break

    for (const it of items) {
      if (!it?.id) continue
      collected.push({
        videoId: String(it.id),
        title: String(it.snippet?.title || 'Untitled Video'),
        description: String(it.snippet?.description || ''),
        channelId: String(it.snippet?.channelId || ''),
        channelTitle: String(it.snippet?.channelTitle || ''),
        publishedAt: String(it.snippet?.publishedAt || new Date().toISOString()),
        isoDuration: it.contentDetails?.duration,
      })
      if (collected.length >= targetMax) break
    }

    if (!json.nextPageToken || nextPageToken===json.nextPageToken) break
    nextPageToken = json.nextPageToken
  }

  return collected
}

/**
 * Fetches the authenticated user's own YouTube channel ID & title right after OAuth.
 */
export async function fetchAuthenticatedYouTubeChannel(
  accessToken: string,
): Promise<{ channelId?: string; channelTitle?: string }> {
  try {
    const res = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10_000),
      },
    )
    if (!res.ok) return {}
    const json = (await res.json()) as {
      items?: Array<{ id?: string; snippet?: { title?: string } }>
    }
    const first = json.items?.[0]
    return {
      channelId: first?.id,
      channelTitle: first?.snippet?.title,
    }
  } catch {
    return {}
  }
}

export interface PushDescriptionResult {
  ok: boolean
  skipped?: boolean
  reason?: string
}

/**
 * Safely updates a YouTube video's `snippet.description` (preserving exact `title`,
 * `categoryId`, `tags`, and `defaultLanguage`). Skips if the video already has
 * `00:00` chapters unless `force: true`.
 */
export async function pushYouTubeVideoDescription(
  payload: Payload,
  params: {
    tenantId: number | string
    videoId: string
    description: string
    force?: boolean
  },
): Promise<PushDescriptionResult> {
  const token = await getValidYouTubeAccessToken(payload, params.tenantId)
  if (!token) {
    return { ok: false, skipped: true, reason: 'youtube_not_connected' }
  }

  // 1. Read current snippet so PUT preserves title, categoryId, tags, and language
  const listRes = await fetch(
    `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${encodeURIComponent(params.videoId)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12_000),
    },
  )
  if (!listRes.ok) {
    const txt = await listRes.text().catch(() => '')
    return { ok: false, reason: `videos.list HTTP ${listRes.status}: ${txt.slice(0, 160)}` }
  }

  const listJson = (await listRes.json()) as {
    items?: Array<{
      id?: string
      snippet?: {
        title?: string
        description?: string
        categoryId?: string
        tags?: string[]
        defaultLanguage?: string
      }
    }>
  }
  const snippet = listJson.items?.[0]?.snippet
  if (!snippet?.title || !snippet.categoryId) {
    return { ok: false, reason: 'video_not_found_or_not_owned' }
  }

  if (!params.force && hasExistingYouTubeChapters(snippet.description)) {
    return { ok: true, skipped: true, reason: 'already_has_chapters' }
  }

  // YouTube max description length is 5,000 chars
  const cleanDescription = params.description.trim().slice(0, 4950)

  const updateRes = await fetch(
    'https://www.googleapis.com/youtube/v3/videos?part=snippet',
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: params.videoId,
        snippet: {
          title: snippet.title,
          categoryId: snippet.categoryId,
          description: cleanDescription,
          ...(Array.isArray(snippet.tags) ? { tags: snippet.tags } : {}),
          ...(snippet.defaultLanguage ? { defaultLanguage: snippet.defaultLanguage } : {}),
        },
      }),
      signal: AbortSignal.timeout(15_000),
    },
  )

  if (!updateRes.ok) {
    const txt = await updateRes.text().catch(() => '')
    return { ok: false, reason: `videos.update HTTP ${updateRes.status}: ${txt.slice(0, 180)}` }
  }

  return { ok: true }
}

/**
 * Safely updates a YouTube video's `snippet.title` (<= 100 chars) while preserving
 * exact `description`, `categoryId`, `tags`, and `defaultLanguage`.
 */
export async function pushYouTubeVideoTitle(
  payload: Payload,
  params: {
    tenantId: number | string
    videoId: string
    title: string
  },
): Promise<{ ok: boolean; skipped?: boolean; title?: string; reason?: string }> {
  const cleanTitle = (params.title || '').trim().slice(0, 100)
  if (!cleanTitle) {
    return { ok: false, reason: 'empty_title' }
  }

  const token = await getValidYouTubeAccessToken(payload, params.tenantId)
  if (!token) {
    return { ok: false, skipped: true, reason: 'youtube_not_connected' }
  }

  const listRes = await fetch(
    `https://www.googleapis.com/youtube/v3/videos?part=snippet&id=${encodeURIComponent(params.videoId)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12_000),
    },
  )
  if (!listRes.ok) {
    const txt = await listRes.text().catch(() => '')
    return { ok: false, reason: `videos.list HTTP ${listRes.status}: ${txt.slice(0, 160)}` }
  }

  const listJson = (await listRes.json()) as {
    items?: Array<{
      snippet?: {
        title?: string
        description?: string
        categoryId?: string
        tags?: string[]
        defaultLanguage?: string
      }
    }>
  }
  const snippet = listJson.items?.[0]?.snippet
  if (!snippet?.categoryId) {
    return { ok: false, reason: 'video_not_found_or_not_owned' }
  }

  const updateRes = await fetch(
    'https://www.googleapis.com/youtube/v3/videos?part=snippet',
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: params.videoId,
        snippet: {
          title: cleanTitle,
          categoryId: snippet.categoryId,
          description: snippet.description || '',
          ...(Array.isArray(snippet.tags) ? { tags: snippet.tags } : {}),
          ...(snippet.defaultLanguage ? { defaultLanguage: snippet.defaultLanguage } : {}),
        },
      }),
      signal: AbortSignal.timeout(15_000),
    },
  )

  if (!updateRes.ok) {
    const txt = await updateRes.text().catch(() => '')
    return { ok: false, reason: `videos.update HTTP ${updateRes.status}: ${txt.slice(0, 180)}` }
  }

  return { ok: true, title: cleanTitle }
}

export interface PushThumbnailResult {
  ok: boolean
  skipped?: boolean
  reason?: string
  thumbnailUrl?: string
}

/**
 * Uploads a custom thumbnail image (< 2 MB JPEG/PNG) back to YouTube via
 * `POST https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=...&uploadType=media`.
 * Costs 50 YouTube Data API v3 quota units per call.
 */
export async function pushYouTubeVideoThumbnail(
  payload: Payload,
  params: {
    tenantId: number | string
    videoId: string
    imageBuffer: Buffer
    mimeType?: 'image/jpeg' | 'image/png'
  },
): Promise<PushThumbnailResult> {
  const token = await getValidYouTubeAccessToken(payload, params.tenantId)
  if (!token) {
    return { ok: false, skipped: true, reason: 'youtube_not_connected' }
  }

  if (!params.imageBuffer || params.imageBuffer.length === 0) {
    return { ok: false, reason: 'empty_image_buffer' }
  }
  if (params.imageBuffer.length > 2 * 1024 * 1024) {
    return { ok: false, reason: `thumbnail_exceeds_2mb (${params.imageBuffer.length} bytes)` }
  }

  const contentType = params.mimeType || 'image/jpeg'
  const uploadUrl = `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(params.videoId)}&uploadType=media`

  const res = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': contentType,
      'Content-Length': String(params.imageBuffer.length),
    },
    body: new Uint8Array(params.imageBuffer),
    signal: AbortSignal.timeout(25_000),
  })

  if (!res.ok) {
    const txt = await res.text().catch(() => '')
    return { ok: false, reason: `thumbnails.set HTTP ${res.status}: ${txt.slice(0, 220)}` }
  }

  try {
    const json = (await res.json()) as {
      items?: Array<{
        maxres?: { url?: string }
        high?: { url?: string }
        default?: { url?: string }
      }>
    }
    const item = json.items?.[0]
    const thumbnailUrl = item?.maxres?.url || item?.high?.url || item?.default?.url
    return { ok: true, ...(thumbnailUrl ? { thumbnailUrl } : {}) }
  } catch {
    return { ok: true }
  }
}

export interface LocalizedVideoText {
  title: string
  description: string
}

export interface PushLocalizationsResult {
  ok: boolean
  skipped?: boolean
  reason?: string
  languagesWritten?: string[]
  existingLanguages?: string[]
}

/**
 * Safely writes YouTube Data API v3 `localizations` (multi-language titles &
 * descriptions for auto-dubbed videos) via `PUT youtube/v3/videos?part=snippet,localizations`.
 * Preserves existing `snippet` fields, ensures `snippet.defaultLanguage` is set
 * (required by YouTube when writing `localizations`), and optionally updates
 * the English `snippet.description` in the same 50-unit API call.
 */
export async function pushYouTubeVideoLocalizations(
  payload: Payload,
  params: {
    tenantId: number | string
    videoId: string
    localizations: Record<string, LocalizedVideoText>
    englishDescription?: string
    forceDescription?: boolean
    defaultLanguage?: string
  },
): Promise<PushLocalizationsResult> {
  const token = await getValidYouTubeAccessToken(payload, params.tenantId)
  if (!token) {
    return { ok: false, skipped: true, reason: 'youtube_not_connected' }
  }

  const listRes = await fetch(
    `https://www.googleapis.com/youtube/v3/videos?part=snippet,localizations&id=${encodeURIComponent(params.videoId)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12_000),
    },
  )
  if (!listRes.ok) {
    const txt = await listRes.text().catch(() => '')
    return { ok: false, reason: `videos.list HTTP ${listRes.status}: ${txt.slice(0, 180)}` }
  }

  const listJson = (await listRes.json()) as {
    items?: Array<{
      id?: string
      snippet?: {
        title?: string
        description?: string
        categoryId?: string
        tags?: string[]
        defaultLanguage?: string
        defaultAudioLanguage?: string
      }
      localizations?: Record<string, LocalizedVideoText>
    }>
  }

  const item = listJson.items?.[0]
  const snippet = item?.snippet
  if (!snippet?.title || !snippet.categoryId) {
    return { ok: false, reason: 'video_not_found_or_not_owned' }
  }

  const existingLocs = item?.localizations || {}
  const mergedLocs: Record<string, LocalizedVideoText> = { ...existingLocs }
  const languagesWritten: string[] = []

  for (const [lang, entry] of Object.entries(params.localizations)) {
    const cleanTitle = (entry?.title || '').trim().slice(0, 98)
    const cleanDesc = (entry?.description || '').trim().slice(0, 4900)
    if (!cleanTitle) continue
    mergedLocs[lang] = {
      title: cleanTitle,
      description: cleanDesc || cleanTitle,
    }
    languagesWritten.push(lang)
  }

  if (languagesWritten.length === 0) {
    return { ok: false, skipped: true, reason: 'no_valid_localizations' }
  }

  const shouldUpdateEnglishDesc =
    Boolean(params.englishDescription?.trim()) &&
    (params.forceDescription || !hasExistingYouTubeChapters(snippet.description))

  const nextDescription = shouldUpdateEnglishDesc
    ? params.englishDescription!.trim().slice(0, 4950)
    : snippet.description || ''

  const defaultLang = snippet.defaultLanguage || params.defaultLanguage || 'en'

  const updateRes = await fetch(
    'https://www.googleapis.com/youtube/v3/videos?part=snippet,localizations',
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: params.videoId,
        snippet: {
          title: snippet.title,
          categoryId: snippet.categoryId,
          description: nextDescription,
          defaultLanguage: defaultLang,
          ...(Array.isArray(snippet.tags) ? { tags: snippet.tags } : {}),
          ...(snippet.defaultAudioLanguage
            ? { defaultAudioLanguage: snippet.defaultAudioLanguage }
            : {}),
        },
        localizations: mergedLocs,
      }),
      signal: AbortSignal.timeout(20_000),
    },
  )

  if (!updateRes.ok) {
    const txt = await updateRes.text().catch(() => '')
    return { ok: false, reason: `videos.update HTTP ${updateRes.status}: ${txt.slice(0, 220)}` }
  }

  return {
    ok: true,
    languagesWritten,
    existingLanguages: Object.keys(existingLocs),
  }
}

function parseSrtTimestampSec(raw: string): number {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/)
  if (!m) return 0
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000
}

/**
 * Parses an SRT caption file into merged ~15-second `TranscriptSegment[]` chunks.
 */
export function parseSrtToTranscriptSegments(srt: string): {
  segments: TranscriptSegment[]
  fullText: string
  wordCount: number
  durationLabel: string | null
} {
  const blocks = (srt || '').replace(/\r\n/g, '\n').split(/\n\s*\n/)
  const rawCues: Array<{ startSec: number; text: string }> = []

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
    if (lines.length < 2) continue
    const timeLineIdx = lines.findIndex((l) => l.includes('-->'))
    if (timeLineIdx < 0) continue
    const startPart = lines[timeLineIdx].split('-->')[0] || ''
    const startSec = Math.floor(parseSrtTimestampSec(startPart))
    const text = lines
      .slice(timeLineIdx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
    if (text) rawCues.push({ startSec, text })
  }

  // Merge short consecutive cues into ~15-20s readable segments
  const segments: TranscriptSegment[] = []
  for (const cue of rawCues) {
    const last = segments[segments.length - 1]
    if (
      last &&
      cue.startSec - last.startSec < 18 &&
      last.text.length + cue.text.length < 280
    ) {
      last.text = `${last.text} ${cue.text}`.trim()
    } else {
      segments.push({ startSec: cue.startSec, text: cue.text })
    }
  }

  const fullText = segments.map((s) => s.text).join(' ').trim()
  return {
    segments,
    fullText,
    wordCount: countTranscriptWords(segments, fullText),
    durationLabel: deriveDurationLabel(segments),
  }
}

export interface OAuthTranscriptResult {
  ok: boolean
  segments: TranscriptSegment[]
  fullText: string
  wordCount: number
  durationLabel: string | null
  language?: string
  sourceLabel?: string
  reason?: string
}

/**
 * Official YouTube Data API v3 Captions fallback (`captions.list` + `captions.download?tfmt=srt`).
 * Works reliably from Railway datacenter IPs (zero InnerTube bot gates) for any video
 * owned by the tenant's connected `youtube.force-ssl` OAuth channel.
 */
export async function fetchYouTubeTranscriptViaOAuth(
  payload: Payload,
  tenantId: number | string,
  videoId: string,
): Promise<OAuthTranscriptResult> {
  const token = await getValidYouTubeAccessToken(payload, tenantId)
  if (!token) {
    return {
      ok: false,
      segments: [],
      fullText: '',
      wordCount: 0,
      durationLabel: null,
      reason: 'youtube_not_connected',
    }
  }

  const listRes = await fetch(
    `https://www.googleapis.com/youtube/v3/captions?part=snippet&videoId=${encodeURIComponent(videoId)}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    },
  )
  if (!listRes.ok) {
    const txt = await listRes.text().catch(() => '')
    return {
      ok: false,
      segments: [],
      fullText: '',
      wordCount: 0,
      durationLabel: null,
      reason: `captions.list HTTP ${listRes.status}: ${txt.slice(0, 160)}`,
    }
  }

  const listJson = (await listRes.json()) as {
    items?: Array<{
      id?: string
      snippet?: {
        language?: string
        trackKind?: string
        name?: string
      }
    }>
  }

  const items = listJson.items || []
  if (items.length === 0) {
    return {
      ok: false,
      segments: [],
      fullText: '',
      wordCount: 0,
      durationLabel: null,
      reason: 'no_caption_tracks_on_youtube',
    }
  }

  // Prefer manual English, then auto-generated English (ASR), then first track
  const chosen =
    items.find((i) => i.snippet?.language?.startsWith('en') && i.snippet?.trackKind !== 'asr') ||
    items.find((i) => i.snippet?.language?.startsWith('en')) ||
    items[0]

  if (!chosen?.id) {
    return {
      ok: false,
      segments: [],
      fullText: '',
      wordCount: 0,
      durationLabel: null,
      reason: 'missing_caption_id',
    }
  }

  const dlRes = await fetch(
    `https://www.googleapis.com/youtube/v3/captions/${encodeURIComponent(chosen.id)}?tfmt=srt`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(20_000),
    },
  )
  if (!dlRes.ok) {
    const txt = await dlRes.text().catch(() => '')
    return {
      ok: false,
      segments: [],
      fullText: '',
      wordCount: 0,
      durationLabel: null,
      reason: `captions.download HTTP ${dlRes.status}: ${txt.slice(0, 160)}`,
    }
  }

  const srtText = await dlRes.text()
  const parsed = parseSrtToTranscriptSegments(srtText)
  if (!parsed.segments.length) {
    return {
      ok: false,
      segments: [],
      fullText: '',
      wordCount: 0,
      durationLabel: null,
      reason: 'empty_srt_captions',
    }
  }

  return {
    ok: true,
    ...parsed,
    language: chosen.snippet?.language || 'en',
    sourceLabel:
      chosen.snippet?.trackKind === 'asr'
        ? 'YouTube Auto-Captions (OAuth API)'
        : 'YouTube Captions (OAuth API)',
  }
}

// ─── Programmatic Playlist & Batch Video Details (Harvester Support) ─────────

export interface EnsurePlaylistResult {
  ok: boolean
  playlistId?: string
  created?: boolean
  reason?: string
}

/**
 * Ensures an Unlisted (or specified privacyStatus) YouTube playlist exists on the
 * tenant's OAuth-connected channel. If `existingPlaylistId` is provided, verifies
 * it exists first; otherwise searches the channel's playlists by title before
 * creating a new one via `POST youtube/v3/playlists`.
 */
export async function ensureYouTubePlaylist(
  payload: Payload,
  params: {
    tenantId: number | string
    title: string
    description?: string
    privacyStatus?: 'unlisted' | 'private' | 'public'
    existingPlaylistId?: string | null
  },
): Promise<EnsurePlaylistResult> {
  const token = await getValidYouTubeAccessToken(payload, params.tenantId)
  if (!token) {
    return { ok: false, reason: 'youtube_not_connected' }
  }

  const cleanTitle = params.title.trim()
  if (!cleanTitle) return { ok: false, reason: 'missing_title' }

  if (params.existingPlaylistId?.trim()) {
    try {
      const checkRes = await fetch(
        `https://www.googleapis.com/youtube/v3/playlists?part=id,snippet&id=${encodeURIComponent(params.existingPlaylistId.trim())}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(10_000),
        },
      )
      if (checkRes.ok) {
        const checkJson = (await checkRes.json()) as { items?: Array<{ id?: string }> }
        if (checkJson.items?.[0]?.id) {
          return { ok: true, playlistId: checkJson.items[0].id, created: false }
        }
      }
    } catch {
      // Fall through to lookup/create
    }
  }

  // Look up existing playlist on the connected channel with matching title
  try {
    const listRes = await fetch(
      'https://www.googleapis.com/youtube/v3/playlists?part=id,snippet&mine=true&maxResults=50',
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(12_000),
      },
    )
    if (listRes.ok) {
      const listJson = (await listRes.json()) as {
        items?: Array<{ id?: string; snippet?: { title?: string } }>
      }
      const match = (listJson.items || []).find(
        (it) => (it.snippet?.title || '').trim().toLowerCase() === cleanTitle.toLowerCase(),
      )
      if (match?.id) {
        return { ok: true, playlistId: match.id, created: false }
      }
    }
  } catch {
    // Proceed to create
  }

  const privacyStatus = params.privacyStatus || 'unlisted'
  const createRes = await fetch(
    'https://www.googleapis.com/youtube/v3/playlists?part=snippet,status',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        snippet: {
          title: cleanTitle.slice(0, 150),
          description: (params.description || `Curated playlist managed by Angel OS`).slice(0, 4500),
        },
        status: { privacyStatus },
      }),
      signal: AbortSignal.timeout(12_000),
    },
  )

  if (!createRes.ok) {
    const txt = await createRes.text().catch(() => '')
    return { ok: false, reason: `playlists.insert HTTP ${createRes.status}: ${txt.slice(0, 180)}` }
  }

  const created = (await createRes.json()) as { id?: string }
  if (!created.id) {
    return { ok: false, reason: 'playlists.insert missing id' }
  }
  return { ok: true, playlistId: created.id, created: true }
}

export interface AddPlaylistItemResult {
  ok: boolean
  added?: boolean
  duplicate?: boolean
  reason?: string
}

/**
 * Adds a YouTube video to a tenant-managed playlist if it is not already present.
 */
export async function addVideoToYouTubePlaylist(
  payload: Payload,
  params: {
    tenantId: number | string
    playlistId: string
    videoId: string
  },
): Promise<AddPlaylistItemResult> {
  const token = await getValidYouTubeAccessToken(payload, params.tenantId)
  if (!token) {
    return { ok: false, reason: 'youtube_not_connected' }
  }

  // Dedupe check via videoId filter (1 quota unit)
  try {
    const checkRes = await fetch(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=id&playlistId=${encodeURIComponent(params.playlistId)}&videoId=${encodeURIComponent(params.videoId)}&maxResults=1`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      },
    )
    if (checkRes.ok) {
      const checkJson = (await checkRes.json()) as { items?: Array<{ id?: string }> }
      if ((checkJson.items || []).length > 0) {
        return { ok: true, added: false, duplicate: true }
      }
    }
  } catch {
    // Continue to insert
  }

  const insRes = await fetch(
    'https://www.googleapis.com/youtube/v3/playlistItems?part=snippet',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        snippet: {
          playlistId: params.playlistId,
          resourceId: {
            kind: 'youtube#video',
            videoId: params.videoId,
          },
        },
      }),
      signal: AbortSignal.timeout(12_000),
    },
  )

  if (!insRes.ok) {
    const txt = await insRes.text().catch(() => '')
    return { ok: false, reason: `playlistItems.insert HTTP ${insRes.status}: ${txt.slice(0, 180)}` }
  }

  return { ok: true, added: true, duplicate: false }
}

export interface YouTubeVideoDetail {
  videoId: string
  title: string
  description: string
  channelId: string
  channelTitle: string
  publishedAt: string
  isoDuration: string | null
  thumbnailUrl: string | null
}

/**
 * Batch-fetches snippet + contentDetails (including ISO 8601 duration) for up to
 * 50 YouTube video IDs per call (1 quota unit per batch). Uses the tenant's OAuth
 * token when available, falling back to `YOUTUBE_API_KEY` / `GOOGLE_API_KEY`.
 */
export async function fetchYouTubeVideosBatch(
  videoIds: string[],
  opts: { accessToken?: string | null; apiKey?: string | null } = {},
): Promise<Map<string, YouTubeVideoDetail>> {
  const result = new Map<string, YouTubeVideoDetail>()
  const uniqueIds = Array.from(new Set(videoIds.map((id) => id.trim()).filter(Boolean)))
  if (uniqueIds.length === 0) return result

  const token = opts.accessToken || null
  const apiKey = opts.apiKey || process.env.YOUTUBE_API_KEY || process.env.GOOGLE_API_KEY || null
  if (!token && !apiKey) return result

  for (let i = 0; i < uniqueIds.length; i += 50) {
    const batch = uniqueIds.slice(i, i + 50)
    const params = new URLSearchParams({
      part: 'snippet,contentDetails',
      id: batch.join(','),
      maxResults: '50',
    })
    if (!token && apiKey) {
      params.set('key', apiKey)
    }

    try {
      const res = await fetch(
        `https://www.googleapis.com/youtube/v3/videos?${params.toString()}`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          signal: AbortSignal.timeout(12_000),
        },
      )
      if (!res.ok) continue
      const json = (await res.json()) as {
        items?: Array<{
          id?: string
          snippet?: {
            title?: string
            description?: string
            channelId?: string
            channelTitle?: string
            publishedAt?: string
            thumbnails?: {
              maxres?: { url?: string }
              high?: { url?: string }
              medium?: { url?: string }
            }
          }
          contentDetails?: { duration?: string }
        }>
      }
      for (const item of json.items || []) {
        if (!item.id) continue
        const s = item.snippet || {}
        result.set(item.id, {
          videoId: item.id,
          title: s.title || '',
          description: s.description || '',
          channelId: s.channelId || '',
          channelTitle: s.channelTitle || '',
          publishedAt: s.publishedAt || '',
          isoDuration: item.contentDetails?.duration || null,
          thumbnailUrl:
            s.thumbnails?.maxres?.url ||
            s.thumbnails?.high?.url ||
            s.thumbnails?.medium?.url ||
            null,
        })
      }
    } catch {
      // Non-fatal: caller falls back gracefully to RSS metadata
    }
  }

  return result
}

export interface YouTubeSubscriptionItem {
  channelId: string
  title: string
  description: string
  thumbnailUrl: string | null
}

/**
 * Lists channels subscribed to by the tenant's OAuth-connected YouTube account
 * (`GET youtube/v3/subscriptions?part=snippet&mine=true`, 1 quota unit).
 */
export async function fetchAuthenticatedYouTubeSubscriptions(
  payload: Payload,
  tenantId: number | string,
  maxResults = 50,
): Promise<{ ok: boolean; subscriptions: YouTubeSubscriptionItem[]; reason?: string }> {
  const token = await getValidYouTubeAccessToken(payload, tenantId)
  if (!token) {
    return { ok: false, subscriptions: [], reason: 'youtube_not_connected' }
  }

  try {
    const limit = Math.max(1, Math.min(50, Math.floor(maxResults)))
    const res = await fetch(
      `https://www.googleapis.com/youtube/v3/subscriptions?part=snippet&mine=true&maxResults=${limit}&order=alphabetical`,
      {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(12_000),
      },
    )
    if (!res.ok) {
      const txt = await res.text().catch(() => '')
      return {
        ok: false,
        subscriptions: [],
        reason: `subscriptions.list HTTP ${res.status}: ${txt.slice(0, 160)}`,
      }
    }
    const json = (await res.json()) as {
      items?: Array<{
        snippet?: {
          title?: string
          description?: string
          resourceId?: { channelId?: string }
          thumbnails?: { default?: { url?: string }; medium?: { url?: string } }
        }
      }>
    }
    const subscriptions: YouTubeSubscriptionItem[] = (json.items || [])
      .map((it) => ({
        channelId: it.snippet?.resourceId?.channelId || '',
        title: it.snippet?.title || '',
        description: (it.snippet?.description || '').slice(0, 160),
        thumbnailUrl: it.snippet?.thumbnails?.default?.url || it.snippet?.thumbnails?.medium?.url || null,
      }))
      .filter((s) => Boolean(s.channelId))

    return { ok: true, subscriptions }
  } catch (err) {
    return {
      ok: false,
      subscriptions: [],
      reason: err instanceof Error ? err.message : String(err),
    }
  }
}

/**
 * Searches YouTube Data API v3 (`search.list`, 100 quota units/call) for recent
 * videos matching a query. Uses tenant OAuth token or `YOUTUBE_API_KEY`.
 */
export async function searchYouTubeVideosApi(
  query: string,
  opts: {
    accessToken?: string | null
    apiKey?: string | null
    maxResults?: number
    publishedAfterIso?: string
  } = {},
): Promise<Array<{ videoId: string; title: string; channelId: string; channelTitle: string; publishedAt: string }>> {
  const token = opts.accessToken || null
  const apiKey = opts.apiKey || process.env.YOUTUBE_API_KEY || process.env.GOOGLE_API_KEY || null
  if ((!token && !apiKey) || !query.trim()) return []

  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    order: 'date',
    q: query.trim(),
    maxResults: String(Math.max(1, Math.min(25, opts.maxResults || 8))),
  })
  if (opts.publishedAfterIso) {
    params.set('publishedAfter', opts.publishedAfterIso)
  }
  if (!token && apiKey) {
    params.set('key', apiKey)
  }

  try {
    const res = await fetch(
      `https://www.googleapis.com/youtube/v3/search?${params.toString()}`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        signal: AbortSignal.timeout(12_000),
      },
    )
    if (!res.ok) return []
    const json = (await res.json()) as {
      items?: Array<{
        id?: { videoId?: string }
        snippet?: {
          title?: string
          channelId?: string
          channelTitle?: string
          publishedAt?: string
        }
      }>
    }
    return (json.items || [])
      .filter((it) => Boolean(it.id?.videoId))
      .map((it) => ({
        videoId: it.id!.videoId!,
        title: it.snippet?.title || '',
        channelId: it.snippet?.channelId || '',
        channelTitle: it.snippet?.channelTitle || '',
        publishedAt: it.snippet?.publishedAt || '',
      }))
  } catch {
    return []
  }
}
