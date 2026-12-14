/**
 * YouTube Thumbnail Enhancer Endpoint — GET / POST /api/youtube/thumbnails
 *
 * Allows authenticated portal managers (or CRON_SECRET admin automation) to:
 *   - Inspect YouTube OAuth connection, overlay config, and Dashcam enhancement ledger
 *   - Configure the transparent 1280x720 overlay PNG & Dashcam filter settings
 *   - Dry-run preview a single video (returns composite JPEG base64 without touching YouTube)
 *   - Apply enhanced thumbnail to 1 video (`thumbnails.set`)
 *   - Run a quota-safe recursive batch across matching Dashcam videos
 */
import type { PayloadHandler } from 'payload'

import { canManagePortal } from '@/utilities/canManagePortal'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { logCaughtError, logError } from '@/utilities/logError'
import { getYouTubeConnectionStatus } from '@/lib/youtube/youtubeOAuth'
import {
  enhanceSingleVideoThumbnail,
  getThumbnailEnhancerConfig,
  getThumbnailEnhancerLedger,
  runDashcamThumbnailBatch,
  saveThumbnailEnhancerConfig,
  syncLiveYouTubeThumbnailToPost,
} from '@/lib/youtube/thumbnailEnhancer'
import {
  getYouTubeLocalizationsLedger,
  localizeSingleYouTubeVideo,
  runAutoDubLocalizationBatch,
} from '@/lib/youtube/youtubeLocalizations'
import {
  pullPostTranscript,
  pushPostDescriptionToYouTube,
  runPostDigestReport,
  updatePostAndYouTubeTitle,
  updatePostReciprocalDescription,
} from '@/lib/youtube/postEnhancementPipeline'
import { youtubePollHandler } from '@/endpoints/youtube-poll'

async function authorizeRequest(
  req: Parameters<PayloadHandler>[0],
  requestedTenantId?: number | string | null,
): Promise<{ ok: boolean; status?: number; error?: string; tenantId?: number }> {
  const url = new URL(req.url || '', 'http://localhost')
  const key = url.searchParams.get('key') || req.headers?.get?.('x-cron-secret') || ''
  const authHeader = req.headers?.get?.('authorization') || ''
  const cronSecret = process.env.CRON_SECRET || ''
  const isCron =
    Boolean(cronSecret) &&
    (key === cronSecret || authHeader === `Bearer ${cronSecret}`)

  const { tenantId: headerTenantId } = await resolveTenantFromHeaders().catch(() => ({ tenantId: null }))
  const tenantId = Number(requestedTenantId || url.searchParams.get('tenantId') || headerTenantId || 1)

  if (isCron) {
    return { ok: true, tenantId }
  }

  if (!req.user) {
    return { ok: false, status: 401, error: 'Authentication required.' }
  }

  const allowed = await canManagePortal(req.payload, req.user, tenantId)
  if (!allowed) {
    return { ok: false, status: 403, error: 'Portal manager permission required.' }
  }

  return { ok: true, tenantId }
}

export const youtubeThumbnailsGetHandler: PayloadHandler = async (req) => {
  const auth = await authorizeRequest(req)
  if (!auth.ok || !auth.tenantId) {
    return Response.json({ error: auth.error }, { status: auth.status || 401 })
  }

  const [ytStatus, config, ledger] = await Promise.all([
    getYouTubeConnectionStatus(req.payload, auth.tenantId),
    getThumbnailEnhancerConfig(req.payload, auth.tenantId),
    getThumbnailEnhancerLedger(req.payload, auth.tenantId),
  ])

  const today = new Date().toISOString().slice(0, 10)
  const dailyCountUsed = ledger.dailyCountDate === today ? ledger.dailyCount || 0 : 0

  return Response.json({
    ok: true,
    tenantId: auth.tenantId,
    youtube: ytStatus,
    config,
    stats: {
      enhancedCount: Object.keys(ledger.processed || {}).length,
      dailyCountUsed,
      dailyCap: config.maxPerDay || 150,
      lastRunAt: ledger.lastRunAt || null,
    },
  })
}

export const youtubeThumbnailsPostHandler: PayloadHandler = async (req) => {
  let body: Record<string, unknown> = {}
  try {
    body = (await req.json?.()) || {}
  } catch {
    body = {}
  }

  const auth = await authorizeRequest(req, body.tenantId as number | string | undefined)
  if (!auth.ok || !auth.tenantId) {
    return Response.json({ error: auth.error }, { status: auth.status || 401 })
  }

  const action = String(body.action || 'status')

  try {
    if (action === 'sync_channel') {
      const origin = 'http://localhost'
      const syncUrl = `${origin}/api/youtube/poll?tenantId=${encodeURIComponent(String(auth.tenantId))}`
      const headers = new Headers()
      if (process.env.CRON_SECRET) {
        headers.set('authorization', `Bearer ${process.env.CRON_SECRET}`)
      }
      const syntheticReq = {
        payload: req.payload,
        user: req.user,
        url: syncUrl,
        method: 'GET',
        headers,
        json: async () => ({}),
      } as unknown as Parameters<PayloadHandler>[0]
      const pollRes = await youtubePollHandler(syntheticReq)
      const pollJson = (await pollRes.json().catch(() => ({}))) as {
        message?: string
        results?: Array<{ created?: number; skipped?: number; thumbnailsUpdated?: number; error?: string }>
      }
      const results = Array.isArray(pollJson.results) ? pollJson.results : []
      const created = results.reduce((sum, r) => sum + (Number(r.created) || 0), 0)
      const skipped = results.reduce((sum, r) => sum + (Number(r.skipped) || 0), 0)
      const thumbnailsUpdated = results.reduce((sum, r) => sum + (Number(r.thumbnailsUpdated) || 0), 0)
      return Response.json({
        ok: pollRes.ok,
        tenantId: auth.tenantId,
        created,
        skipped,
        thumbnailsUpdated,
        connectorsPolled: results.length,
        message: pollJson.message || `Synced ${results.length} channel(s): ${created} new, ${skipped} existing.`,
        results,
      })
    }

    if (action === 'configure') {
      const updated = await saveThumbnailEnhancerConfig(req.payload, auth.tenantId, {
        ...(body.overlayUrl !== undefined ? { overlayUrl: String(body.overlayUrl) } : {}),
        ...(body.overlayMediaId !== undefined
          ? { overlayMediaId: body.overlayMediaId as number | string }
          : {}),
        ...(body.titleFilterRegex !== undefined
          ? { titleFilterRegex: String(body.titleFilterRegex) }
          : {}),
        ...(typeof body.excludeShorts === 'boolean' ? { excludeShorts: body.excludeShorts } : {}),
        ...(typeof body.showTitleBanner === 'boolean'
          ? { showTitleBanner: body.showTitleBanner }
          : {}),
        ...(typeof body.maxPerDay === 'number' ? { maxPerDay: body.maxPerDay } : {}),
      })
      return Response.json({ ok: true, tenantId: auth.tenantId, config: updated })
    }

    if (action === 'preview' || action === 'apply_one') {
      const videoId = String(body.videoId || '').trim()
      if (!videoId) {
        return Response.json({ error: 'videoId is required' }, { status: 400 })
      }
      const frameSource =
        body.frameSource === 'frame1' ||
        body.frameSource === 'frame2' ||
        body.frameSource === 'frame3'
          ? body.frameSource
          : 'auto'
      const res = await enhanceSingleVideoThumbnail(req.payload, {
        tenantId: auth.tenantId,
        postId: body.postId as number | string | undefined,
        videoId,
        rawTitle: typeof body.rawTitle === 'string' ? body.rawTitle : undefined,
        titleOverride: typeof body.titleOverride === 'string' ? body.titleOverride : undefined,
        dateBadgeOverride:
          typeof body.dateBadgeOverride === 'string' ? body.dateBadgeOverride : undefined,
        vibeTagOverride:
          typeof body.vibeTagOverride === 'string' ? body.vibeTagOverride : undefined,
        frameSource,
        dryRun: action === 'preview' || Boolean(body.dryRun),
        force: Boolean(body.force),
        includePreviewBase64: action === 'preview' && body.includePreviewBase64 !== false,
      })
      return Response.json(res, { status: res.ok ? 200 : 502 })
    }

    if (action === 'sync_meta_image') {
      const videoId = String(body.videoId || '').trim()
      if (!videoId) {
        return Response.json({ error: 'videoId is required' }, { status: 400 })
      }
      const res = await syncLiveYouTubeThumbnailToPost(req.payload, {
        tenantId: auth.tenantId,
        postId: body.postId as number | string | undefined,
        videoId,
      })
      return Response.json(res, { status: res.ok ? 200 : 502 })
    }

    if (action === 'run_batch') {
      const summary = await runDashcamThumbnailBatch(req.payload, {
        tenantId: auth.tenantId,
        limit: typeof body.limit === 'number' ? body.limit : 10,
        dryRun: Boolean(body.dryRun),
        force: Boolean(body.force),
      })
      return Response.json(summary)
    }

    if (action === 'pull_transcript') {
      const res = await pullPostTranscript(req.payload, {
        tenantId: auth.tenantId,
        postId: body.postId as number | string | undefined,
        videoId: typeof body.videoId === 'string' ? body.videoId : undefined,
        force: Boolean(body.force),
      })
      if (!res.ok) {
        void logError({
          level: 'warning',
          source: 'youtube/pull_transcript',
          message: `pull_transcript failed (tenant=${auth.tenantId}, video=${String(body.videoId || '')}): ${res.reason || 'unknown'}`,
          tenantId: auth.tenantId,
        })
      }
      return Response.json(res, { status: res.ok ? 200 : 422 })
    }

    if (action === 'update_description') {
      const res = await updatePostReciprocalDescription(req.payload, {
        tenantId: auth.tenantId,
        postId: body.postId as number | string | undefined,
        videoId: typeof body.videoId === 'string' ? body.videoId : undefined,
      })
      return Response.json(res, { status: res.ok ? 200 : 422 })
    }

    if (action === 'run_digest') {
      const preset =
        body.preset === 'trip_memoir' ||
        body.preset === 'history_dossier' ||
        body.preset === 'creator_doc'
          ? body.preset
          : undefined
      const res = await runPostDigestReport(req.payload, {
        tenantId: auth.tenantId,
        postId: body.postId as number | string | undefined,
        videoId: typeof body.videoId === 'string' ? body.videoId : undefined,
        preset,
      })
      return Response.json(res, { status: res.ok ? 200 : 422 })
    }

    if (action === 'update_title') {
      const res = await updatePostAndYouTubeTitle(req.payload, {
        tenantId: auth.tenantId,
        postId: body.postId as number | string | undefined,
        videoId: typeof body.videoId === 'string' ? body.videoId : undefined,
        title: typeof body.title === 'string' ? body.title : '',
        syncYouTube: body.syncYouTube !== false,
      })
      return Response.json(res, { status: res.ok ? 200 : 422 })
    }

    if (action === 'push_description') {
      const res = await pushPostDescriptionToYouTube(req.payload, {
        tenantId: auth.tenantId,
        postId: body.postId as number | string | undefined,
        videoId: typeof body.videoId === 'string' ? body.videoId : undefined,
        descriptionOverride:
          typeof body.descriptionOverride === 'string' ? body.descriptionOverride : undefined,
        includeDigest: Boolean(body.includeDigest),
        force: Boolean(body.force),
      })
      return Response.json(res, { status: res.ok ? 200 : 502 })
    }

    if (action === 'localize_status') {
      const ledger = await getYouTubeLocalizationsLedger(req.payload, auth.tenantId)
      const today = new Date().toISOString().slice(0, 10)
      return Response.json({
        ok: true,
        tenantId: auth.tenantId,
        localizedCount: Object.keys(ledger.localized || {}).length,
        dailyCountUsed: ledger.dailyCountDate === today ? ledger.dailyCount || 0 : 0,
        dailyCap: 150,
        lastRunAt: ledger.lastRunAt || null,
      })
    }

    if (action === 'localize_one') {
      const videoId = String(body.videoId || '').trim()
      if (!videoId) {
        return Response.json({ error: 'videoId is required' }, { status: 400 })
      }
      const res = await localizeSingleYouTubeVideo(req.payload, {
        tenantId: auth.tenantId,
        videoId,
        rawTitle: typeof body.rawTitle === 'string' ? body.rawTitle : undefined,
        rawDescription: typeof body.rawDescription === 'string' ? body.rawDescription : undefined,
        languages: Array.isArray(body.languages)
          ? body.languages.map((x) => String(x))
          : undefined,
        requireAutoDub: typeof body.requireAutoDub === 'boolean' ? body.requireAutoDub : false,
        syncDescription: body.syncDescription !== false,
        dryRun: Boolean(body.dryRun),
        force: Boolean(body.force),
      })
      return Response.json(res, { status: res.ok ? 200 : 502 })
    }

    if (action === 'localize_batch') {
      const summary = await runAutoDubLocalizationBatch(req.payload, {
        tenantId: auth.tenantId,
        limit: typeof body.limit === 'number' ? body.limit : 5,
        scanCap: typeof body.scanCap === 'number' ? body.scanCap : 40,
        requireAutoDub: typeof body.requireAutoDub === 'boolean' ? body.requireAutoDub : true,
        syncDescription: body.syncDescription !== false,
        dryRun: Boolean(body.dryRun),
        force: Boolean(body.force),
      })
      return Response.json(summary)
    }

    return youtubeThumbnailsGetHandler(req)
  } catch (err) {
    void logCaughtError(`youtube/thumbnails:${action}`, err, {
      tenantId: auth.tenantId,
    })
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    )
  }
}
