/**
 * Unified Per-Post YouTube Enhancement Pipeline (Stages 1-4)
 *
 * Powers the manager-only YouTube Studio Cockpit on `/posts/[slug]` (and LEO):
 *   Stage 1: `pullPostTranscript` — fetches YouTube captions & attaches collapsible Transcript block
 *   Stage 2: `updatePostReciprocalDescription` — builds chapters + formatted Post description
 *   Stage 3: `runPostDigestReport` — runs Chronicle Enhanced Post Report (Trip Memoir / Deep Analysis / Creator Digest)
 *   Stage 4: `pushPostDescriptionToYouTube` — pushes chapters/description back to YouTube (`videos.update`)
 *            (+ Stage 4b `localizeSingleYouTubeVideo` for 20-language Auto-Dub SEO)
 *   Stage 5: `enhanceSingleVideoThumbnail` — Crew Sticker + Title/Date/Mood Thumbnail Enhancer
 */
import type { Payload } from 'payload'

import { extractYouTubeVideoId } from '@/lib/youtube/thumbnailEnhancer'
import {
  fetchYouTubeTranscriptViaOAuth,
  pushYouTubeVideoDescription,
} from '@/lib/youtube/youtubeOAuth'
import { fetchYouTubeTranscript } from '@/utilities/youtubeTranscripts'
import {
  generateReciprocalVideoMeta,
  type ReciprocalVideoMeta,
} from '@/utilities/videoReciprocalMeta'
import {
  buildReportPrompt,
  CHRONICLE_PRESETS,
  markdownToLexicalReport,
  resolveReportTimestamps,
  type ChroniclePresetId,
} from '@/lib/chronicler/chronicler'
import {
  createHeadingNode,
  createLexicalContent,
  createRichParagraphNode,
  createTextNode,
} from '@/utilities/lexicalHelpers'

type LayoutBlock = {
  blockType?: string
  blockName?: string
  fullText?: string
  segments?: Array<{ startSec: number; text: string }>
  wordCount?: number
  durationLabel?: string
  [k: string]: unknown
}

interface LoadedPost {
  id: number | string
  title?: string
  slug?: string
  sourceUrl?: string
  publishedOn?: string
  meta?: { description?: string; [k: string]: unknown }
  layout?: LayoutBlock[]
}

async function loadPostForVideo(
  payload: Payload,
  tenantId: number | string,
  postId?: number | string,
  videoId?: string,
): Promise<LoadedPost | null> {
  if (postId) {
    const doc = (await payload
      .findByID({
        collection: 'posts',
        id: postId,
        depth: 0,
        overrideAccess: true,
      })
      .catch(() => null)) as LoadedPost | null
    if (doc) return doc
  }
  if (videoId) {
    const found = await payload.find({
      collection: 'posts',
      where: {
        and: [
          { tenant: { equals: Number(tenantId) } },
          { sourceUrl: { contains: videoId } },
        ],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    return (found.docs[0] as unknown as LoadedPost) || null
  }
  return null
}

function findTranscriptBlock(layout: LayoutBlock[] | undefined): LayoutBlock | null {
  if (!Array.isArray(layout)) return null
  return (
    layout.find(
      (b) =>
        b?.blockType === 'transcript' &&
        (Boolean(b.fullText && String(b.fullText).trim().length > 20) ||
          (Array.isArray(b.segments) && b.segments.length > 0)),
    ) || null
  )
}

function buildDescriptionContentBlock(
  reciprocal: ReciprocalVideoMeta,
): LayoutBlock {
  const nodes: Record<string, unknown>[] = []
  nodes.push(createHeadingNode('Episode Overview & Chapters', 'h2'))
  if (reciprocal.summary) {
    nodes.push(createRichParagraphNode([createTextNode(reciprocal.summary)]))
  }
  if (Array.isArray(reciprocal.chapters) && reciprocal.chapters.length > 0) {
    nodes.push(createHeadingNode('Chapters', 'h3'))
    for (const ch of reciprocal.chapters) {
      nodes.push(
        createRichParagraphNode([
          createTextNode(`${ch.timestamp} `, 1),
          createTextNode(ch.label),
        ]),
      )
    }
  }
  return {
    blockType: 'content',
    blockName: 'youtube-reciprocal-description',
    columns: [{ size: 'full', richText: createLexicalContent(nodes) }],
  }
}

/**
 * Stage 1: Pulls YouTube captions & attaches/updates the collapsible Transcript block on the Post.
 */
export async function pullPostTranscript(
  payload: Payload,
  params: {
    tenantId: number | string
    postId?: number | string
    videoId?: string
    force?: boolean
  },
): Promise<{
  ok: boolean
  hasTranscript: boolean
  wordCount?: number
  durationLabel?: string
  reason?: string
}> {
  const post = await loadPostForVideo(payload, params.tenantId, params.postId, params.videoId)
  if (!post) return { ok: false, hasTranscript: false, reason: 'post_not_found' }

  const videoId = extractYouTubeVideoId(params.videoId || post.sourceUrl)
  if (!videoId) return { ok: false, hasTranscript: false, reason: 'missing_video_id' }

  const existingLayout = Array.isArray(post.layout) ? post.layout : []
  const existingTx = findTranscriptBlock(existingLayout)
  if (existingTx && !params.force) {
    return {
      ok: true,
      hasTranscript: true,
      wordCount: Number(existingTx.wordCount || 0) || undefined,
      durationLabel: existingTx.durationLabel ? String(existingTx.durationLabel) : undefined,
      reason: 'already_has_transcript',
    }
  }

  let segments: Array<{ startSec: number; text: string }> = []
  let fullText = ''
  let wordCount = 0
  let durationLabel: string | undefined
  let language = 'en'
  let sourceLabel = 'YouTube Captions'

  // Try free public InnerTube transcript first, then fall back to authenticated YouTube Data API v3
  // (`captions.list` + `captions.download?tfmt=srt`) so Railway datacenter bot gates never block owned videos.
  const fetched = await fetchYouTubeTranscript(videoId).catch(() => null)
  if (fetched && fetched.status === 'ok' && fetched.segments?.length) {
    segments = fetched.segments
    fullText = fetched.fullText
    wordCount = fetched.wordCount
    durationLabel = fetched.durationLabel || undefined
    language = fetched.language || 'en'
    sourceLabel = fetched.sourceLabel || 'YouTube Captions'
  } else {
    const oauthTx = await fetchYouTubeTranscriptViaOAuth(payload, params.tenantId, videoId)
    if (!oauthTx.ok || !oauthTx.segments.length) {
      return {
        ok: false,
        hasTranscript: false,
        reason: oauthTx.reason || fetched?.status || 'no_captions_available',
      }
    }
    segments = oauthTx.segments
    fullText = oauthTx.fullText
    wordCount = oauthTx.wordCount
    durationLabel = oauthTx.durationLabel || undefined
    language = oauthTx.language || 'en'
    sourceLabel = oauthTx.sourceLabel || 'YouTube Captions (OAuth API)'
  }

  const txBlock: LayoutBlock = {
    blockType: 'transcript',
    heading: 'Full Video Transcript',
    videoUrl: post.sourceUrl || `https://www.youtube.com/watch?v=${videoId}`,
    sourceLabel,
    language,
    defaultCollapsed: true,
    enableSearch: true,
    wordCount,
    durationLabel,
    segments,
    fullText: fullText.slice(0, 490_000),
  }

  const withoutOldTx = existingLayout.filter((b) => b?.blockType !== 'transcript')
  const nextLayout = [...withoutOldTx, txBlock]

  await (payload as any).update({
    collection: 'posts',
    id: post.id,
    data: { layout: nextLayout },
    overrideAccess: true,
  })

  return {
    ok: true,
    hasTranscript: true,
    wordCount,
    durationLabel,
  }
}

/**
 * Stage 2: Generates reciprocal summary + `00:00` chapters from the Post's Transcript
 * and updates the Post's delineated description block + SEO meta (preserving Chronicle reports).
 */
export async function updatePostReciprocalDescription(
  payload: Payload,
  params: {
    tenantId: number | string
    postId?: number | string
    videoId?: string
  },
): Promise<{
  ok: boolean
  summary?: string
  chaptersCount?: number
  youtubeDescription?: string
  reason?: string
}> {
  const post = await loadPostForVideo(payload, params.tenantId, params.postId, params.videoId)
  if (!post) return { ok: false, reason: 'post_not_found' }

  const existingLayout = Array.isArray(post.layout) ? post.layout : []
  const tx = findTranscriptBlock(existingLayout)
  if (!tx) {
    return { ok: false, reason: 'transcript_required' }
  }

  const segments = Array.isArray(tx.segments) ? tx.segments : []
  const fullText = String(tx.fullText || segments.map((s) => s.text).join(' '))
  const reciprocal = await generateReciprocalVideoMeta({
    title: post.title || 'YouTube Video',
    description: post.meta?.description || '',
    segments,
    fullText,
  })

  if (!reciprocal) {
    return { ok: false, reason: 'reciprocal_generation_failed' }
  }

  const descBlock = buildDescriptionContentBlock(reciprocal)
  const reportBlocks = existingLayout.filter((b) => b?.blockName === 'chronicle-report')
  const txBlocks = existingLayout.filter((b) => b?.blockType === 'transcript')
  const otherBlocks = existingLayout.filter(
    (b) =>
      b?.blockName !== 'chronicle-report' &&
      b?.blockName !== 'youtube-reciprocal-description' &&
      b?.blockType !== 'transcript',
  )

  const nextLayout = [...reportBlocks, descBlock, ...otherBlocks, ...txBlocks]

  await (payload as any).update({
    collection: 'posts',
    id: post.id,
    data: {
      layout: nextLayout,
      meta: {
        ...(post.meta || {}),
        description: (reciprocal.summary || '').slice(0, 160),
      },
    },
    overrideAccess: true,
    context: { disableTranscriptIndex: true },
  })

  return {
    ok: true,
    summary: reciprocal.summary,
    chaptersCount: reciprocal.chapters?.length || 0,
    youtubeDescription: reciprocal.youtubeDescription,
  }
}

/**
 * Stage 3: Runs the Chronicle Enhanced Post Digest / Deep Analysis template on the Post's
 * Transcript and places the structured report at the top of `post.layout` (preserving
 * description and transcript blocks below it).
 */
export async function runPostDigestReport(
  payload: Payload,
  params: {
    tenantId: number | string
    postId?: number | string
    videoId?: string
    preset?: Exclude<ChroniclePresetId, 'custom'>
  },
): Promise<{
  ok: boolean
  preset?: string
  chars?: number
  reason?: string
}> {
  const post = await loadPostForVideo(payload, params.tenantId, params.postId, params.videoId)
  if (!post) return { ok: false, reason: 'post_not_found' }

  const existingLayout = Array.isArray(post.layout) ? post.layout : []
  const tx = findTranscriptBlock(existingLayout)
  if (!tx) {
    return { ok: false, reason: 'transcript_required' }
  }

  const apiKey = process.env.GOOGLE_AI_API_KEY || process.env.GEMINI_API_KEY || ''
  if (!apiKey) return { ok: false, reason: 'GOOGLE_AI_API_KEY not configured' }

  const tenant = (await payload
    .findByID({
      collection: 'tenants',
      id: Number(params.tenantId),
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)) as { name?: string; slug?: string } | null

  const defaultPreset: Exclude<ChroniclePresetId, 'custom'> =
    tenant?.slug === 'mlb' || tenant?.slug === 'sls' ? 'history_dossier' : 'trip_memoir'
  const chosenPreset =
    params.preset && params.preset in CHRONICLE_PRESETS ? params.preset : defaultPreset
  const template = CHRONICLE_PRESETS[chosenPreset]

  // Format transcript with [t=sec] anchors so Chronicle links clickable timestamps
  const segments = Array.isArray(tx.segments) ? tx.segments : []
  const transcriptText =
    segments.length > 0
      ? segments
          .map((s) => `[t=${Math.floor(Number(s.startSec || 0))}] ${s.text}`)
          .join('\n')
          .slice(0, 85_000)
      : String(tx.fullText || '').slice(0, 85_000)

  const prompt = buildReportPrompt({
    channelName: tenant?.name || 'Channel',
    videoTitle: post.title || 'YouTube Video',
    publishedOn: post.publishedOn ? String(post.publishedOn).slice(0, 10) : null,
    videoUrl: post.sourceUrl || null,
    transcript: transcriptText,
    template,
  })

  const model = process.env.GOOGLE_MODEL || 'gemini-2.5-flash'
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.45, maxOutputTokens: 4096 },
      }),
      signal: AbortSignal.timeout(60_000),
    },
  )

  if (!res.ok) {
    const errTxt = await res.text().catch(() => '')
    return { ok: false, reason: `Gemini HTTP ${res.status}: ${errTxt.slice(0, 160)}` }
  }

  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
  }
  const mdText = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || ''
  if (!mdText) return { ok: false, reason: 'empty_digest_response' }

  const resolvedMd = template.includeTimestampLinks
    ? resolveReportTimestamps(mdText, post.sourceUrl || null)
    : resolveReportTimestamps(mdText, null)
  const lexical = markdownToLexicalReport(resolvedMd)

  const reportBlock: LayoutBlock = {
    blockType: 'content',
    blockName: 'chronicle-report',
    columns: [{ size: 'full', richText: lexical }],
  }

  const existingIdx = existingLayout.findIndex((b) => b?.blockName === 'chronicle-report')
  const nextLayout =
    existingIdx >= 0
      ? existingLayout.map((b, i) => (i === existingIdx ? reportBlock : b))
      : [reportBlock, ...existingLayout]

  await (payload as any).update({
    collection: 'posts',
    id: post.id,
    data: { layout: nextLayout },
    overrideAccess: true,
    context: { disableTranscriptIndex: true },
  })

  return {
    ok: true,
    preset: chosenPreset,
    chars: resolvedMd.length,
  }
}

/**
 * Stage 4a: Pushes reciprocal summary & timestamped chapters back to YouTube `snippet.description`.
 */
export async function pushPostDescriptionToYouTube(
  payload: Payload,
  params: {
    tenantId: number | string
    postId?: number | string
    videoId?: string
    descriptionOverride?: string
    force?: boolean
  },
): Promise<{ ok: boolean; skipped?: boolean; reason?: string }> {
  const post = await loadPostForVideo(payload, params.tenantId, params.postId, params.videoId)
  const videoId = extractYouTubeVideoId(params.videoId || post?.sourceUrl)
  if (!videoId) return { ok: false, reason: 'missing_video_id' }

  let description = (params.descriptionOverride || '').trim()
  if (!description && post) {
    const tx = findTranscriptBlock(post.layout)
    if (tx) {
      const segments = Array.isArray(tx.segments) ? tx.segments : []
      const fullText = String(tx.fullText || segments.map((s) => s.text).join(' '))
      const reciprocal = await generateReciprocalVideoMeta({
        title: post.title || 'YouTube Video',
        description: post.meta?.description || '',
        segments,
        fullText,
      }).catch(() => null)
      if (reciprocal?.youtubeDescription) {
        description = reciprocal.youtubeDescription
      }
    }
    if (!description && post.meta?.description) {
      description = post.meta.description
    }
  }

  if (!description) {
    return { ok: false, reason: 'no_description_or_transcript_available' }
  }

  return pushYouTubeVideoDescription(payload, {
    tenantId: params.tenantId,
    videoId,
    description,
    force: Boolean(params.force),
  })
}
