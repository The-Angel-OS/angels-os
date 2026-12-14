/**
 * Video Harvester API Endpoints
 *
 *   - GET  /api/harvester-ops/config     — Tenant harvester config + YT OAuth status + last receipt
 *   - POST /api/harvester-ops/config     — Save tenant harvester config
 *   - POST /api/harvester-ops/ai-filter  — Gemini Flash channel/search filter builder from brief
 *   - POST /api/harvester-ops/run        — Run harvester for current tenant (manual or ?dryRun=1)
 *   - GET/POST /api/harvester-ops/cron   — Daily cron iterating all tenants with enabled harvester
 *
 * Security:
 *   - Portal manager (`canManagePortal`) or `super_admin` for tenant config/filter/run.
 *   - `Authorization: Bearer CRON_SECRET` or `super_admin` for `/api/harvester-ops/cron`.
 */
import type { PayloadHandler } from 'payload'

import {
  buildAiHarvesterFilter,
  getHarvesterConfig,
  getLastHarvesterReceipt,
  listHarvesterProfiles,
  runVideoHarvesterForTenant,
  saveHarvesterConfig,
} from '@/lib/youtube/videoHarvester'
import {
  fetchAuthenticatedYouTubeSubscriptions,
  getYouTubeConnectionStatus,
  listYouTubeAccounts,
} from '@/lib/youtube/youtubeOAuth'
import { canManagePortal } from '@/utilities/canManagePortal'
import { generateImage } from '@/utilities/imageGeneration'
import { logCaughtError } from '@/utilities/logError'

async function resolveTargetTenantId(
  req: Parameters<PayloadHandler>[0],
  explicitTenantId?: number | string | null,
): Promise<number | null> {
  if (explicitTenantId != null && String(explicitTenantId).trim() !== '') {
    if (/^\d+$/.test(String(explicitTenantId))) return Number(explicitTenantId)
    const bySlug = await req.payload.find({
      collection: 'tenants',
      where: { slug: { equals: String(explicitTenantId).trim().toLowerCase() } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    if (bySlug.docs?.[0]?.id != null) return Number(bySlug.docs[0].id)
  }

  const xTenant = req.headers?.get?.('x-tenant-id')?.trim()
  if (xTenant) {
    if (/^\d+$/.test(xTenant)) return Number(xTenant)
    const byHeader = await req.payload.find({
      collection: 'tenants',
      where: { slug: { equals: xTenant.toLowerCase() } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    if (byHeader.docs?.[0]?.id != null) return Number(byHeader.docs[0].id)
  }

  const hostRaw = req.headers?.get?.('x-forwarded-host') || req.headers?.get?.('host') || ''
  const domain = hostRaw.split(':')[0]?.trim().toLowerCase()
  if (domain && domain !== 'localhost') {
    const parts = domain.split('.')
    if (parts.length >= 3 && parts[0]) {
      const bySub = await req.payload.find({
        collection: 'tenants',
        where: { slug: { equals: parts[0] } },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
      if (bySub.docs?.[0]?.id != null) return Number(bySub.docs[0].id)
    }
  }

  return null
}

function isCronAuthorized(req: Parameters<PayloadHandler>[0]): boolean {
  const secret = process.env.CRON_SECRET
  const auth = req.headers?.get?.('authorization') || ''
  const url = new URL(req.url || '', 'http://localhost')
  const key = url.searchParams.get('key')
  const isSuperAdmin = Boolean(
    req.user && ((req.user as { roles?: string[] }).roles || []).includes('super_admin'),
  )
  return isSuperAdmin || Boolean(secret && (auth === `Bearer ${secret}` || key === secret))
}

export const harvesterConfigGetHandler: PayloadHandler = async (req) => {
  const url = new URL(req.url || '', 'http://localhost')
  const tenantId = await resolveTargetTenantId(req, url.searchParams.get('tenantId'))
  if (!tenantId) {
    return Response.json({ error: 'Unable to resolve tenant' }, { status: 400 })
  }
  if (!isCronAuthorized(req)) {
    if (!req.user) {
      return Response.json({ error: 'Authentication required' }, { status: 401 })
    }
    if (!(await canManagePortal(req.payload, req.user, tenantId))) {
      return Response.json({ error: 'Portal manager permission required' }, { status: 403 })
    }
  }

  const profileId = url.searchParams.get('profileId') || 'default'
  const [config, youtube, lastReceipt, profiles, youtubeAccounts] = await Promise.all([
    getHarvesterConfig(req.payload, tenantId, profileId),
    getYouTubeConnectionStatus(req.payload, tenantId),
    getLastHarvesterReceipt(req.payload, tenantId, profileId),
    listHarvesterProfiles(req.payload, tenantId),
    listYouTubeAccounts(req.payload, tenantId),
  ])

  return Response.json({
    ok: true,
    tenantId,
    profileId,
    config,
    youtube,
    youtubeAccounts,
    lastReceipt,
    profiles,
  })
}

export const harvesterConfigPostHandler: PayloadHandler = async (req) => {
  const body = (await req.json?.().catch(() => ({}))) as Record<string, unknown>
  const tenantId = await resolveTargetTenantId(
    req,
    (body.tenantId as string | number | undefined) ?? null,
  )
  if (!tenantId) {
    return Response.json({ error: 'Unable to resolve tenant' }, { status: 400 })
  }
  if (!isCronAuthorized(req)) {
    if (!req.user) {
      return Response.json({ error: 'Authentication required' }, { status: 401 })
    }
    if (!(await canManagePortal(req.payload, req.user, tenantId))) {
      return Response.json({ error: 'Portal manager permission required' }, { status: 403 })
    }
  }

  const profileId =
    typeof body.profileId === 'string' && body.profileId.trim() ? body.profileId.trim() : 'default'
  const saved = await saveHarvesterConfig(req.payload, tenantId, body, profileId)
  const profiles = await listHarvesterProfiles(req.payload, tenantId)
  return Response.json({ ok: true, tenantId, profileId: saved.profileId, config: saved, profiles })
}

export const harvesterAiFilterHandler: PayloadHandler = async (req) => {
  if (!req.user) {
    return Response.json({ error: 'Authentication required' }, { status: 401 })
  }
  const body = (await req.json?.().catch(() => ({}))) as Record<string, unknown>
  const tenantId = await resolveTargetTenantId(
    req,
    (body.tenantId as string | number | undefined) ?? null,
  )
  if (!tenantId) {
    return Response.json({ error: 'Unable to resolve tenant' }, { status: 400 })
  }
  if (!(await canManagePortal(req.payload, req.user, tenantId))) {
    return Response.json({ error: 'Portal manager permission required' }, { status: 403 })
  }

  const brief = typeof body.brief === 'string' ? body.brief : ''
  const suggestion = await buildAiHarvesterFilter(brief)
  return Response.json({ ok: true, suggestion })
}

export const harvesterSubscriptionsHandler: PayloadHandler = async (req) => {
  const url = new URL(req.url || '', 'http://localhost')
  const tenantId = await resolveTargetTenantId(req, url.searchParams.get('tenantId'))
  if (!tenantId) {
    return Response.json({ error: 'Unable to resolve tenant' }, { status: 400 })
  }
  if (!isCronAuthorized(req)) {
    if (!req.user) {
      return Response.json({ error: 'Authentication required' }, { status: 401 })
    }
    if (!(await canManagePortal(req.payload, req.user, tenantId))) {
      return Response.json({ error: 'Portal manager permission required' }, { status: 403 })
    }
  }

  const res = await fetchAuthenticatedYouTubeSubscriptions(req.payload, tenantId, 50)
  return Response.json({
    ok: res.ok,
    tenantId,
    subscriptions: res.subscriptions,
    ...(res.reason ? { reason: res.reason } : {}),
  })
}

export const harvesterRunHandler: PayloadHandler = async (req) => {
  const url = new URL(req.url || '', 'http://localhost')
  const body = (await req.json?.().catch(() => ({}))) as Record<string, unknown>
  const tenantId = await resolveTargetTenantId(
    req,
    (body.tenantId as string | number | undefined) ?? url.searchParams.get('tenantId'),
  )
  if (!tenantId) {
    return Response.json({ error: 'Unable to resolve tenant' }, { status: 400 })
  }

  const cronOk = isCronAuthorized(req)
  if (!cronOk) {
    if (!req.user) {
      return Response.json({ error: 'Authentication required' }, { status: 401 })
    }
    if (!(await canManagePortal(req.payload, req.user, tenantId))) {
      return Response.json({ error: 'Portal manager permission required' }, { status: 403 })
    }
  }

  const dryRun = url.searchParams.get('dryRun') === '1' || body.dryRun === true
  const profileId =
    (typeof body.profileId === 'string' && body.profileId.trim()) ||
    url.searchParams.get('profileId') ||
    undefined
  try {
    const receipt = await runVideoHarvesterForTenant(req.payload, tenantId, {
      manual: !cronOk,
      dryRun,
      profileId,
    })
    return Response.json({ ok: receipt.status !== 'FAILED', receipt })
  } catch (err) {
    logCaughtError('harvester-ops/run', err)
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : 'Harvester run failed' },
      { status: 500 },
    )
  }
}

export const harvesterCronHandler: PayloadHandler = async (req) => {
  if (!isCronAuthorized(req)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    const tenantsRes = await req.payload.find({
      collection: 'tenants',
      limit: 100,
      depth: 0,
      overrideAccess: true,
    })
    const receipts = []
    for (const t of tenantsRes.docs || []) {
      const tid = Number(t.id)
      if (!Number.isFinite(tid)) continue
      const profiles = await listHarvesterProfiles(req.payload, tid)
      for (const p of profiles) {
        if (!p.enabled) continue
        const receipt = await runVideoHarvesterForTenant(req.payload, tid, {
          manual: false,
          profileId: p.profileId,
        })
        receipts.push(receipt)
      }
    }

    const totalCreated = receipts.reduce((s, r) => s + r.createdPosts, 0)
    const totalPlaylistAdded = receipts.reduce((s, r) => s + r.playlistAdded, 0)

    return Response.json({
      ok: true,
      tenantsRun: receipts.length,
      totalCreated,
      totalPlaylistAdded,
      receipts,
    })
  } catch (err) {
    logCaughtError('harvester-ops/cron', err)
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : 'Harvester cron failed' },
      { status: 500 },
    )
  }
}

/**
 * Generates & attaches R2 editorial cover images (`hero.media` + `meta.image`)
 * for non-video published Posts in a tenant that lack a header/meta image.
 * POST /api/harvester-ops/backfill-covers
 */
export const harvesterBackfillCoversHandler: PayloadHandler = async (req) => {
  const url = new URL(req.url || '', 'http://localhost')
  const body = (await req.json?.().catch(() => ({}))) as Record<string, unknown>
  const tenantId = await resolveTargetTenantId(
    req,
    (body.tenantId as string | number | undefined) ?? url.searchParams.get('tenantId'),
  )
  if (!tenantId) {
    return Response.json({ error: 'Unable to resolve tenant' }, { status: 400 })
  }
  if (!isCronAuthorized(req)) {
    if (!req.user) {
      return Response.json({ error: 'Authentication required' }, { status: 401 })
    }
    if (!(await canManagePortal(req.payload, req.user, tenantId))) {
      return Response.json({ error: 'Portal manager permission required' }, { status: 403 })
    }
  }

  const limit = Math.max(1, Math.min(10, Number(body.limit ?? url.searchParams.get('limit')) || 5))

  try {
    const postsRes = await req.payload.find({
      collection: 'posts',
      where: {
        and: [
          { tenant: { equals: tenantId } },
          { _status: { equals: 'published' } },
        ],
      },
      sort: '-publishedOn',
      limit: 50,
      depth: 0,
      overrideAccess: true,
    })

    const updated: Array<{ id: number | string; slug: string; mediaId: number | string }> = []
    const errors: string[] = []

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for (const doc of (postsRes.docs || []) as any[]) {
      if (updated.length >= limit) break
      const hasYouTube =
        typeof doc.sourceUrl === 'string' &&
        (doc.sourceType === 'youtube' || doc.sourceUrl.includes('youtu'))
      if (hasYouTube) continue
      if (doc.meta?.image || doc.hero?.media) continue

      try {
        const title = String(doc.title || 'Editorial Briefing')
        const desc = String(doc.meta?.description || '').slice(0, 200)
        const gen = await generateImage(
          {
            prompt: `Editorial widescreen header illustration for "${title}". ${desc}`,
            autoUpload: true,
            tenantId,
            enhancementContext: {
              brandStyle:
                'cinematic 16:9 editorial journalism photography, moody deep slate & sky-blue palette, no text, no watermarks',
            },
          },
          req.payload,
        )
        if (!gen.success || !gen.mediaId) {
          errors.push(`${doc.slug}: ${gen.error || 'image generation failed'}`)
          continue
        }
        await req.payload.update({
          collection: 'posts',
          id: doc.id,
          data: {
            hero: {
              ...(doc.hero && typeof doc.hero === 'object' ? doc.hero : {}),
              type: doc.hero?.type && doc.hero.type !== 'none' ? doc.hero.type : 'lowImpact',
              media: gen.mediaId,
            },
            meta: {
              ...(doc.meta && typeof doc.meta === 'object' ? doc.meta : {}),
              image: gen.mediaId,
            },
          } as never,
          overrideAccess: true,
        })
        updated.push({ id: doc.id, slug: String(doc.slug || ''), mediaId: gen.mediaId })
      } catch (e) {
        errors.push(`${doc.slug}: ${e instanceof Error ? e.message : String(e)}`)
      }
    }

    const includeEndeavors = body.includeEndeavors === true || url.searchParams.get('includeEndeavors') === '1'
    const updatedEndeavors: Array<{ id: number | string; name: string; mediaId: number | string }> = []

    if (includeEndeavors) {
      try {
        const endRes = await req.payload.find({
          collection: 'endeavors',
          where: {
            or: [
              { 'federation.networkVisible': { equals: true } },
              { status: { equals: 'active' } },
            ],
          } as never,
          limit: 30,
          depth: 0,
          overrideAccess: true,
        })
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        for (const end of (endRes.docs || []) as any[]) {
          if (updatedEndeavors.length >= limit) break
          if (end.coverImage) continue
          const endTenantId =
            typeof end.tenant === 'object' && end.tenant !== null ? Number(end.tenant.id) : Number(end.tenant)
          const gen = await generateImage(
            {
              prompt: `Editorial widescreen directory cover banner for portal "${end.name || 'Angel OS Portal'}". ${String(end.tagline || end.description || '').slice(0, 180)}`,
              autoUpload: true,
              ...(Number.isFinite(endTenantId) && endTenantId > 0 ? { tenantId: endTenantId } : {}),
              enhancementContext: {
                brandStyle:
                  'cinematic 16:9 modern dark editorial portal cover art, crisp atmospheric lighting, no text, no watermarks',
              },
            },
            req.payload,
          )
          if (gen.success && gen.mediaId) {
            await req.payload.update({
              collection: 'endeavors',
              id: end.id,
              data: {
                coverImage: gen.mediaId,
                ...(!end.logo ? { logo: gen.mediaId } : {}),
              } as never,
              overrideAccess: true,
            })
            updatedEndeavors.push({ id: end.id, name: String(end.name || ''), mediaId: gen.mediaId })
          }
        }
      } catch (e) {
        errors.push(`endeavors: ${e instanceof Error ? e.message : String(e)}`)
      }
    }

    return Response.json({
      ok: true,
      tenantId,
      updatedCount: updated.length,
      updated,
      updatedEndeavorsCount: updatedEndeavors.length,
      updatedEndeavors,
      errors,
    })
  } catch (err) {
    logCaughtError('harvester-ops/backfill-covers', err)
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : 'Cover backfill failed' },
      { status: 500 },
    )
  }
}
