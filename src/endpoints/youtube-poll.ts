/**
 * YouTube Channel Poll Endpoint — GET /api/youtube/poll
 *
 * Vercel Cron target (every 60 minutes): iterates all enabled `youtube_channel`
 * connectors, fetches each channel's RSS feed, and creates Posts for any new
 * videos not already ingested (deduplicated via sourceUrl).
 *
 * Connector config shape:
 *   {
 *     "channelId": "UC...",          // YouTube channel ID (required)
 *     "limit": 10,                   // Max videos per poll (default 10, max 15)
 *     "status": "published",         // Post status: "draft" | "published" (default "published")
 *     "categories": ["Ministry"]     // Optional category names to assign
 *   }
 *
 * Security: Protected by Authorization: Bearer CRON_SECRET.
 * Vercel Cron automatically injects this header in production.
 */

import type { Payload, PayloadHandler, Where } from 'payload'
import { findAllConnectors } from '@/utilities/resolveConnector'
import { markConnectorActive, markConnectorError } from '@/utilities/bridgeHelpers'
import { fetchYouTubeChannelFeed } from '@/utilities/youtubeMetadata'
import { fetchYouTubeTranscript } from '@/utilities/youtubeTranscripts'
import { generateReciprocalVideoMeta, type ReciprocalVideoMeta } from '@/utilities/videoReciprocalMeta'
import { pushYouTubeVideoDescription, pushYouTubeVideoTitle } from '@/lib/youtube/youtubeOAuth'
import { enhanceSingleVideoThumbnail, parseDashcamDateAndTitle } from '@/lib/youtube/thumbnailEnhancer'
import { getJsonSetting } from '@/services/SettingService'
import { logCaughtError } from '@/utilities/logError'
import {
  buildYouTubePostContentBlocks,
  hasLegacyUnformattedDescription,
} from '@/utilities/youtubeDescriptionFormatter'

// ─── Types ────────────────────────────────────────────────────────────────

interface ConnectorConfig {
  channelId?: string
  limit?: number
  status?: 'draft' | 'published'
  categories?: string[]
  autoUpdateYouTubeDescription?: boolean
  autoGenerateTitle?: boolean
  autoGenerateThumbnailOverlay?: boolean
}

interface PollResult {
  connectorId: string
  channelId: string
  created: number
  enriched?: number
  titlesUpdated?: number
  descriptionsFormatted?: number
  youtubeUpdated?: number
  thumbnailsUpdated?: number
  skipped: number
  failed: number
  error?: string
  errors?: string[]
}

// ─── Handler ──────────────────────────────────────────────────────────────

export const youtubePollHandler: PayloadHandler = async (req) => {
  const { payload } = req

  // ── Verify cron authorization ─────────────────────────────────
  const authHeader = req.headers.get('authorization')
  const cronSecret = process.env.CRON_SECRET

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  // Optional idempotent backfill for known flagship YouTube channels (?ensureKnown=1)
  const reqUrl = new URL(req.url || '', 'http://localhost')
  if (reqUrl.searchParams.get('ensureKnown') === '1') {
    const knownChannels = [
      {
        tenantSlug: 'clearwater-cruisin',
        name: "Clearwater Cruisin' YouTube Sync",
        channelId: 'UCdOAHfkg7LcKLlzpD8Spydw',
        categories: ['Videos'],
      },
      {
        tenantSlug: 'mlb',
        name: 'My Lunch Break YouTube Sync',
        channelId: 'UC7Za5DiASIbqT8fuhiDBU6Q',
        categories: ['Episodes'],
      },
    ]
    for (const known of knownChannels) {
      try {
        const tRes = await payload.find({
          collection: 'tenants',
          where: { slug: { equals: known.tenantSlug } },
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })
        const tenant = tRes.docs?.[0] as { id?: number | string } | undefined
        if (!tenant?.id) continue

        const existingConn = await payload.find({
          collection: 'connectors',
          where: {
            and: [
              { tenant: { equals: tenant.id } },
              { type: { equals: 'youtube_channel' } },
            ],
          },
          limit: 5,
          depth: 0,
          overrideAccess: true,
        })
        const alreadyHas = (existingConn.docs || []).some(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (c: any) => String(c?.config?.channelId || '').trim() === known.channelId,
        )
        if (!alreadyHas) {
          await payload.create({
            collection: 'connectors',
            data: {
              tenant: tenant.id,
              name: known.name,
              type: 'youtube_channel',
              enabled: true,
              status: 'active',
              config: {
                channelId: known.channelId,
                limit: 15,
                status: 'published',
                categories: known.categories,
              },
            } as never,
            overrideAccess: true,
          })
        }
      } catch (err) {
        logCaughtError('youtube-poll/ensure-known', err)
      }
    }
  }

  // ── Find all enabled youtube_channel connectors (optionally scoped to ?tenantId=) ──
  const filterTenantRaw = reqUrl.searchParams.get('tenantId')
  const filterTenantId = filterTenantRaw && /^\d+$/.test(filterTenantRaw) ? Number(filterTenantRaw) : null

  let connectors: Awaited<ReturnType<typeof findAllConnectors>>
  try {
    const allConnectors = await findAllConnectors(payload, 'youtube_channel')
    connectors =
      filterTenantId != null
        ? allConnectors.filter((c) => Number(c.tenantId) === filterTenantId)
        : allConnectors
  } catch (err) {
    logCaughtError('youtube-poll/fetch-connectors', err)
    return Response.json({ error: 'Failed to fetch connectors' }, { status: 500 })
  }

  // Read global ScheduledJobs config for youtube-poll (optional autoGenerateThumbnailOverlay)
  const jobCfg =
    (await getJsonSetting<Record<string, unknown>>(
      payload,
      { entityName: 'ScheduledJobs', entityId: 'global' },
      'config:youtube-poll',
    ).catch(() => null)) || {}

  if (connectors.length === 0) {
    return Response.json({ message: 'No youtube_channel connectors found', results: [] })
  }

  // ── Process each connector ────────────────────────────────────
  const results: PollResult[] = []

  for (const connector of connectors) {
    const cfg = connector.config as unknown as ConnectorConfig
    const channelId = cfg?.channelId?.trim()

    if (!channelId) {
      await markConnectorError(payload, connector.id, 'Missing channelId in config')
      results.push({
        connectorId: connector.id,
        channelId: '',
        created: 0,
        skipped: 0,
        failed: 0,
        error: 'Missing channelId in config',
      })
      continue
    }

    try {
      // Read per-portal ScheduledJobs config first, falling back to legacy global config
      const portalJobCfg =
        (await getJsonSetting<Record<string, unknown>>(
          payload,
          { entityName: 'ScheduledJobs', entityId: 'portal', tenantId: Number(connector.tenantId) },
          'config:youtube-poll',
        ).catch(() => null)) || {}
      const effectiveJobCfg = { ...jobCfg, ...portalJobCfg }

      const configuredMax = Number(effectiveJobCfg.maxPerPoll ?? cfg.limit ?? 15)
      const effectiveLimit = Math.min(Math.max(Number.isFinite(configuredMax) ? configuredMax : 15, 1), 50)

      // All 3 2-way write-back toggles default ON unless explicitly disabled
      const effectiveAutoDesc =
        typeof cfg.autoUpdateYouTubeDescription === 'boolean'
          ? cfg.autoUpdateYouTubeDescription
          : effectiveJobCfg.autoUpdateYouTubeDescription !== false
      const effectiveAutoTitle =
        typeof cfg.autoGenerateTitle === 'boolean'
          ? cfg.autoGenerateTitle
          : effectiveJobCfg.autoGenerateTitle !== false
      const effectiveAutoThumb =
        typeof cfg.autoGenerateThumbnailOverlay === 'boolean'
          ? cfg.autoGenerateThumbnailOverlay
          : effectiveJobCfg.autoGenerateThumbnailOverlay !== false

      const result = await pollSingleChannel(payload, {
        connectorId: connector.id,
        tenantId: connector.tenantId,
        channelId,
        limit: effectiveLimit,
        status: cfg.status === 'draft' ? 'draft' : 'published',
        categoryNames: cfg.categories,
        autoUpdateYouTubeDescription: effectiveAutoDesc,
        autoGenerateTitle: effectiveAutoTitle,
        autoGenerateThumbnailOverlay: effectiveAutoThumb,
      })

      results.push(result)

      if (!result.error) {
        await markConnectorActive(payload, connector.id)
      } else {
        await markConnectorError(payload, connector.id, result.error)
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error'
      logCaughtError('youtube-poll/connector', err)
      await markConnectorError(payload, connector.id, message)
      results.push({
        connectorId: connector.id,
        channelId,
        created: 0,
        skipped: 0,
        failed: 0,
        error: message,
      })
    }
  }

  const totalCreated = results.reduce((sum, r) => sum + r.created, 0)
  const totalEnriched = results.reduce((sum, r) => sum + (r.enriched || 0), 0)
  const totalTitlesUpdated = results.reduce((sum, r) => sum + (r.titlesUpdated || 0), 0)
  const totalDescriptionsFormatted = results.reduce((sum, r) => sum + (r.descriptionsFormatted || 0), 0)
  const totalYouTubeUpdated = results.reduce((sum, r) => sum + (r.youtubeUpdated || 0), 0)
  const totalSkipped = results.reduce((sum, r) => sum + r.skipped, 0)

  return Response.json({
    connectors: connectors.length,
    totalCreated,
    totalEnriched,
    totalTitlesUpdated,
    totalDescriptionsFormatted,
    totalYouTubeUpdated,
    totalSkipped,
    results,
  })
}

// ─── Per-Channel Poll Logic ───────────────────────────────────────────────

async function pollSingleChannel(
  payload: Payload,
  opts: {
    connectorId: string
    tenantId: string
    channelId: string
    limit: number
    status: 'draft' | 'published'
    categoryNames?: string[]
    autoUpdateYouTubeDescription?: boolean
    autoGenerateTitle?: boolean
    autoGenerateThumbnailOverlay?: boolean
  },
): Promise<PollResult> {
  const {
    connectorId,
    tenantId,
    channelId,
    limit,
    status,
    categoryNames,
    autoUpdateYouTubeDescription = true,
    autoGenerateTitle = true,
    autoGenerateThumbnailOverlay = true,
  } = opts

  // Fetch the RSS feed (no API key required)
  const feed = await fetchYouTubeChannelFeed(channelId, limit)
  if (feed.length === 0) {
    return {
      connectorId,
      channelId,
      created: 0,
      skipped: 0,
      failed: 0,
      error: 'No videos in RSS feed (channel may not exist or has no public videos)',
    }
  }

  // Resolve categories once (tenant-scoped, by name → ID) + ensure generic 'youtube-sync' ("Channel Videos") category
  const categoryIds: (number | string)[] = []
  try {
    const syncCatRes = await (payload as any).find({
      collection: 'categories',
      where: {
        and: [
          { tenant: { equals: tenantId } },
          { slug: { equals: 'youtube-sync' } },
        ],
      } as Where,
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    if (syncCatRes.docs?.[0]?.id != null) {
      categoryIds.push(syncCatRes.docs[0].id)
    } else {
      const createdSyncCat = await (payload as any).create({
        collection: 'categories',
        data: {
          title: 'Channel Videos',
          slug: 'youtube-sync',
          tenant: tenantId,
        },
        overrideAccess: true,
      })
      if (createdSyncCat?.id != null) categoryIds.push(createdSyncCat.id)
    }
  } catch {
    // Non-critical
  }
  // Also always attach the tenant's primary `videos` category (if present) so
  // newly synced uploads immediately appear under the Videos menu & filter.
  try {
    const videosCatRes = await (payload as any).find({
      collection: 'categories',
      where: {
        and: [
          { tenant: { equals: tenantId } },
          { slug: { equals: 'videos' } },
        ],
      } as Where,
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    const vidCatId = videosCatRes.docs?.[0]?.id
    if (vidCatId != null && !categoryIds.some((id) => String(id) === String(vidCatId))) {
      categoryIds.push(vidCatId)
    }
  } catch {
    // Non-critical
  }
  if (categoryNames?.length) {
    for (const name of categoryNames) {
      try {
        const found = await (payload as any).find({
          collection: 'categories',
          where: {
            and: [
              { tenant: { equals: tenantId } },
              { title: { contains: name } },
            ],
          } as Where,
          limit: 1,
          overrideAccess: true,
        })
        if (found.docs[0] && !categoryIds.includes(found.docs[0].id)) {
          categoryIds.push(found.docs[0].id)
        }
      } catch {
        // Non-critical — skip category
      }
    }
  }

  let created = 0
  let enriched = 0
  let titlesUpdated = 0
  let descriptionsFormatted = 0
  let youtubeUpdated = 0
  let thumbnailsUpdated = 0
  let skipped = 0
  let failed = 0
  const errors: string[] = []
  const numericTenantId =
    typeof tenantId === 'string' && /^\d+$/.test(tenantId) ? Number(tenantId) : tenantId

  for (const video of feed) {
    // Deduplication: tenant-scoped check on sourceUrl OR videoId substring
    let existingDoc: any = null
    try {
      const existing = await (payload as any).find({
        collection: 'posts',
        where: {
          and: [
            { tenant: { equals: numericTenantId } },
            {
              or: [
                { sourceUrl: { equals: video.sourceUrl } },
                ...(video.videoId ? [{ sourceUrl: { contains: video.videoId } }] : []),
              ],
            },
          ],
        } as Where,
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })

      existingDoc = existing.docs?.[0] || null
    } catch {
      // If dedup check fails, skip this video to avoid duplicates
      skipped++
      continue
    }

    const cleanTitle = (video.title || `Video: ${video.videoId}`).trim().slice(0, 140)

    // If the post already exists:
    //   1. Automatically sync renamed titles for any video in the recent RSS window (slug stays intact)
    //   2. Upgrade legacy unformatted "Watch on YouTube:" wall-of-text descriptions into delineated blocks
    //   3. Backfill missing Transcript block / strip legacy redundant `video` block
    if (existingDoc) {
      const existingLayout: Array<Record<string, any>> = Array.isArray(existingDoc.layout)
        ? existingDoc.layout
        : []
      const hasTranscript = existingLayout.some((b) => b?.blockType === 'transcript')
      const hasRedundantVideo = existingLayout.some((b) => b?.blockType === 'video')
      const existingTitle = String(existingDoc.title || '').trim()
      const titleChanged = Boolean(cleanTitle && existingTitle !== cleanTitle)
      const needsDescFormat = hasLegacyUnformattedDescription(existingLayout)
      const existingCatIds: (number | string)[] = Array.isArray(existingDoc.categories)
        ? existingDoc.categories.map((c: any) => (typeof c === 'object' && c != null ? c.id : c)).filter((id: any) => id != null)
        : []
      const missingCatIds = categoryIds.filter(
        (id) => !existingCatIds.some((ex) => String(ex) === String(id)),
      )
      const needsCatBackfill = missingCatIds.length > 0

      if (hasTranscript && !hasRedundantVideo && !titleChanged && !needsDescFormat && !needsCatBackfill) {
        skipped++
        continue
      }

      try {
        let transcriptBlock: Record<string, any> | null = null
        let reciprocal: ReciprocalVideoMeta | null = null
        if (!hasTranscript && video.videoId) {
          const fetched = await fetchYouTubeTranscript(video.videoId).catch(() => null)
          if (fetched && fetched.status === 'ok' && fetched.segments.length > 0) {
            reciprocal = await generateReciprocalVideoMeta({
              title: cleanTitle,
              channelName: video.channelName,
              description: video.description || fetched.description,
              segments: fetched.segments,
              fullText: fetched.fullText,
            }).catch(() => null)
            transcriptBlock = {
              blockType: 'transcript',
              heading: 'Full Video Transcript',
              videoUrl: video.sourceUrl,
              sourceLabel: fetched.sourceLabel || 'YouTube Captions',
              language: fetched.language || 'en',
              defaultCollapsed: true,
              enableSearch: true,
              wordCount: fetched.wordCount,
              durationLabel: fetched.durationLabel || undefined,
              segments: fetched.segments,
              fullText: fetched.fullText,
            }
          }
        }

        if (transcriptBlock || hasRedundantVideo || titleChanged || needsDescFormat || needsCatBackfill) {
          const patch: Record<string, any> = {}

          if (needsCatBackfill) {
            patch.categories = [...existingCatIds, ...missingCatIds]
          }

          if (titleChanged) {
            patch.title = cleanTitle
            const existingMetaTitle = existingDoc.meta?.title
            if (!existingMetaTitle || existingMetaTitle === existingTitle) {
              patch.meta = { ...(existingDoc.meta || {}), title: cleanTitle }
            }
          }

          if (transcriptBlock || hasRedundantVideo || needsDescFormat) {
            // Preserve Chronicler report blocks and any non-YouTube custom blocks untouched
            const cleanedLayout = existingLayout.filter((b) => b?.blockType !== 'video')
            const shouldRebuildYtBlocks = Boolean(reciprocal || needsDescFormat)
            let nextLayout = cleanedLayout
            if (shouldRebuildYtBlocks) {
              const preserved = cleanedLayout.filter(
                (b, idx) =>
                  b?.blockName === 'chronicle-report' ||
                  b?.blockType === 'transcript' ||
                  (b?.blockType !== 'content' && b?.blockType !== 'video') ||
                  (b?.blockType === 'content' &&
                    b?.blockName !== 'youtube-summary' &&
                    b?.blockName !== 'youtube-description' &&
                    idx > 0),
              )
              const reportBlocks = preserved.filter((b) => b?.blockName === 'chronicle-report')
              const otherBlocks = preserved.filter((b) => b?.blockName !== 'chronicle-report')
              const freshYtBlocks = buildYouTubePostContentBlocks({
                cleanTitle,
                sourceUrl: video.sourceUrl,
                rawDescription: video.description,
                reciprocal,
              })
              nextLayout = [...reportBlocks, ...freshYtBlocks, ...otherBlocks]
            }
            if (transcriptBlock) nextLayout.push(transcriptBlock)
            patch.layout = nextLayout
          }

          if (reciprocal?.summary) {
            patch.meta = {
              ...(patch.meta || existingDoc.meta || {}),
              description: reciprocal.summary.slice(0, 160),
            }
          }

          await (payload as any).update({
            collection: 'posts',
            id: existingDoc.id,
            data: patch,
            overrideAccess: true,
            ...(transcriptBlock ? {} : { context: { disableTranscriptIndex: true } }),
          })
          if (titleChanged) titlesUpdated++
          if (needsDescFormat) descriptionsFormatted++
          if (transcriptBlock || hasRedundantVideo || needsCatBackfill) enriched++

          // Reciprocal writeback to YouTube video description if OAuth is connected
          if (autoUpdateYouTubeDescription && video.videoId && reciprocal?.youtubeDescription) {
            const ytRes = await pushYouTubeVideoDescription(payload, {
              tenantId: numericTenantId,
              videoId: video.videoId,
              description: reciprocal.youtubeDescription,
            }).catch(() => ({ ok: false, skipped: true }))
            if (ytRes.ok && !ytRes.skipped) youtubeUpdated++
          }
        } else {
          skipped++
        }
      } catch {
        skipped++
      }
      continue
    }

    // Create new post (NO redundant `video` block — PostHero frames `sourceType: 'youtube'` + `sourceUrl`)
    try {
      const baseSlug = cleanTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64)
      const vidSuffix = (video.videoId || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 11)
      const slug = [baseSlug || 'video', vidSuffix].filter(Boolean).join('-')

      // Best-effort transcript fetch + reciprocal timestamped chapters/navigational clues
      let transcriptBlock: Record<string, any> | null = null
      let reciprocal: ReciprocalVideoMeta | null = null
      if (video.videoId) {
        const fetched = await fetchYouTubeTranscript(video.videoId).catch(() => null)
        if (fetched && fetched.status === 'ok' && fetched.segments.length > 0) {
          reciprocal = await generateReciprocalVideoMeta({
            title: cleanTitle,
            channelName: video.channelName,
            description: video.description || fetched.description,
            segments: fetched.segments,
            fullText: fetched.fullText,
          }).catch(() => null)
          transcriptBlock = {
            blockType: 'transcript',
            heading: 'Full Video Transcript',
            videoUrl: video.sourceUrl,
            sourceLabel: fetched.sourceLabel || 'YouTube Captions',
            language: fetched.language || 'en',
            defaultCollapsed: true,
            enableSearch: true,
            wordCount: fetched.wordCount,
            durationLabel: fetched.durationLabel || undefined,
            segments: fetched.segments,
            fullText: fetched.fullText,
          }
        }
      }

      const layout: Array<Record<string, any>> = [
        ...buildYouTubePostContentBlocks({
          cleanTitle,
          sourceUrl: video.sourceUrl,
          rawDescription: video.description,
          reciprocal,
        }),
      ]
      if (transcriptBlock) layout.push(transcriptBlock)
      layout.push({ blockType: 'comments', heading: 'Comments' })

      const postData: Record<string, any> = {
        title: cleanTitle,
        slug,
        _status: status,
        access: 'public',
        sourceUrl: video.sourceUrl,
        sourceType: 'youtube',
        videoMeta: {
          videoId: video.videoId || null,
          channelId,
          channelTitle: video.channelName || null,
          isChannelSync: true,
        },
        publishedOn: video.publishedAt || new Date().toISOString(),
        layout,
        ...(reciprocal?.summary ? { meta: { description: reciprocal.summary.slice(0, 160) } } : {}),
        tenant: numericTenantId,
      }

      if (categoryIds.length) postData.categories = categoryIds

      const createdDoc = await (payload as any).create({
        collection: 'posts',
        data: postData,
        overrideAccess: true,
      })
      created++

      // Reciprocal writeback to YouTube video description if OAuth is connected
      if (autoUpdateYouTubeDescription && video.videoId && reciprocal?.youtubeDescription) {
        const ytRes = await pushYouTubeVideoDescription(payload, {
          tenantId: numericTenantId,
          videoId: video.videoId,
          description: reciprocal.youtubeDescription,
        }).catch(() => ({ ok: false, skipped: true }))
        if (ytRes.ok && !ytRes.skipped) youtubeUpdated++
      }

      // Optional polished title write-back to Post + YouTube when OAuth is connected
      let effectiveTitle = cleanTitle
      if (autoGenerateTitle && video.videoId) {
        const parsed = parseDashcamDateAndTitle(cleanTitle, video.publishedAt)
        const candidate = parsed.headline && parsed.headline.length >= 6 ? parsed.headline : ''
        if (candidate && candidate !== cleanTitle) {
          const titleRes = await pushYouTubeVideoTitle(payload, {
            tenantId: numericTenantId,
            videoId: video.videoId,
            title: candidate,
          }).catch(() => ({ ok: false, skipped: true }))
          if (titleRes.ok && !titleRes.skipped) {
            effectiveTitle = candidate
            titlesUpdated++
            if (createdDoc?.id) {
              await (payload as any)
                .update({
                  collection: 'posts',
                  id: createdDoc.id,
                  data: { title: candidate },
                  overrideAccess: true,
                  context: { disableTranscriptIndex: true },
                })
                .catch(() => {})
            }
          }
        }
      }

      // Optional brand overlay + title thumbnail writeback to YouTube (thumbnails.set)
      if (autoGenerateThumbnailOverlay && video.videoId) {
        const thumbRes = await enhanceSingleVideoThumbnail(payload, {
          tenantId: numericTenantId,
          postId: createdDoc?.id,
          videoId: video.videoId,
          rawTitle: effectiveTitle,
          dryRun: false,
        }).catch(() => ({ ok: false }))
        if (thumbRes.ok) thumbnailsUpdated++
      }
    } catch (err) {
      logCaughtError('youtube-poll/create-post', err)
      errors.push(`${video.videoId}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 180))
      failed++
    }
  }

  return {
    connectorId,
    channelId,
    created,
    enriched,
    titlesUpdated,
    descriptionsFormatted,
    youtubeUpdated,
    thumbnailsUpdated,
    skipped,
    failed,
    ...(errors.length ? { errors } : {}),
  }
}
