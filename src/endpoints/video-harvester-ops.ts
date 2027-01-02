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
  dismissHarvesterVideoId,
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
    research: Number(tenantId)===46 ? (await (await import('@/services/guardianTurn')).pool(req.payload).query('select count(*)::int as total,max(observed_at) as checked from guardian_likes where tenant_id=46')).rows[0] : null,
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
  const fullSweep = url.searchParams.get('fullSweep') === '1' || body.fullSweep === true
  const lookbackRaw = body.lookbackHours ?? url.searchParams.get('lookbackHours')
  const lookbackHours =
    lookbackRaw != null && String(lookbackRaw).trim() !== '' && Number.isFinite(Number(lookbackRaw))
      ? Number(lookbackRaw)
      : undefined
  const profileId =
    (typeof body.profileId === 'string' && body.profileId.trim()) ||
    url.searchParams.get('profileId') ||
    undefined
  try {
    const receipt = await runVideoHarvesterForTenant(req.payload, tenantId, {
      manual: !cronOk,
      dryRun,
      profileId,
      lookbackHours,
      fullSweep,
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

/**
 * POST /api/harvester-ops/hide-post
 * Owner-only 1-click Hide: unpublishes a Post (`_status: 'draft'`) AND records its
 * YouTube videoId in the tenant's dismissed blocklist so future 7-day sweeps never re-sync it.
 */
export const harvesterHidePostHandler: PayloadHandler = async (req) => {
  const body = (await req.json?.().catch(() => ({}))) as {
    postId?: number | string
    tenantId?: number | string
  }
  const postId = body.postId
  if (postId == null || String(postId).trim() === '') {
    return Response.json({ ok: false, error: 'postId is required' }, { status: 400 })
  }
  if (!req.user) {
    return Response.json({ ok: false, error: 'Authentication required' }, { status: 401 })
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const post = (await req.payload.findByID({
      collection: 'posts',
      id: postId,
      depth: 0,
      overrideAccess: true,
    })) as any
    if (!post) {
      return Response.json({ ok: false, error: 'Post not found' }, { status: 404 })
    }

    const postTenantId =
      typeof post.tenant === 'object' && post.tenant != null ? post.tenant.id : post.tenant
    const tenantId = Number(postTenantId || body.tenantId || 1)

    if (!isCronAuthorized(req) && !(await canManagePortal(req.payload, req.user, tenantId))) {
      return Response.json({ ok: false, error: 'Portal manager permission required' }, { status: 403 })
    }

    // 1. Unpublish cleanly (keeps row in DB so dedup also sees it)
    await (req.payload as any).update({
      collection: 'posts',
      id: post.id,
      data: { _status: 'draft' },
      overrideAccess: true,
      context: { disableTranscriptIndex: true },
    })

    // 2. Also record videoId in tenant dismissed list (belt & suspenders if hard-deleted later)
    let videoId = String(post.videoMeta?.videoId || '').trim()
    if (!videoId && typeof post.sourceUrl === 'string') {
      const m = post.sourceUrl.match(/(?:[?&]v=|youtu\.be\/|embed\/)([a-zA-Z0-9_-]{11})/)
      if (m?.[1]) videoId = m[1]
    }
    if (videoId) {
      await dismissHarvesterVideoId(req.payload, tenantId, videoId)
    }

    return Response.json({ ok: true, postId: post.id, hidden: true, dismissedVideoId: videoId || null })
  } catch (err) {
    logCaughtError('harvester-ops/hide-post', err)
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : 'Could not hide post' },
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

  const backfillComments =
    body.backfillComments === true || url.searchParams.get('backfillComments') === '1'
  const allTenants =
    (body.allTenants === true || url.searchParams.get('allTenants') === '1') && isCronAuthorized(req)
  const tagChannelSync =
    body.tagChannelSync === true || url.searchParams.get('tagChannelSync') === '1'
  const rawLimit = body.limit ?? url.searchParams.get('limit')
  const limit =
    rawLimit === 0 || rawLimit === '0'
      ? 0
      : Math.max(1, Math.min(15, Number(rawLimit) || 5))

  try {
    let commentsInserted = 0
    let versionCommentsInserted = 0
    let channelSyncTagged = 0

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pool = (req.payload.db as any)?.pool as
      | { query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>>; rowCount?: number | null }> }
      | undefined

    // 1. Zero-token idempotent SQL backfill for Comments block across existing Posts
    if (backfillComments && pool) {
      const blockTablesRes = await pool.query(`
        SELECT c1.table_name
        FROM information_schema.columns c1
        JOIN information_schema.columns c2
          ON c1.table_schema = c2.table_schema AND c1.table_name = c2.table_name
        WHERE c1.table_schema = 'public'
          AND c1.table_name LIKE 'posts_blocks_%'
          AND c1.column_name = '_parent_id'
          AND c2.column_name = '_order'
          AND EXISTS (
            SELECT 1 FROM information_schema.columns c3
            WHERE c3.table_schema = 'public'
              AND c3.table_name = c1.table_name
              AND c3.column_name = '_path'
          )
      `)
      const postBlockTables = blockTablesRes.rows
        .map((r) => String(r.table_name || ''))
        .filter((t) => /^posts_blocks_[a-z0-9_]+$/.test(t))

      const orderUnions =
        postBlockTables.length > 0
          ? postBlockTables
              .map((t) => `SELECT "_parent_id", "_order" FROM "${t}" WHERE "_path" = 'layout'`)
              .join(' UNION ALL ')
          : `SELECT "_parent_id", "_order" FROM "posts_blocks_comments" WHERE 1=0`

      const tenantWhere = allTenants ? '' : 'AND p.tenant_id = $1'
      const insertCommentsSql = `
        WITH max_orders AS (
          SELECT "_parent_id", MAX("_order") AS max_order
          FROM (${orderUnions}) u
          GROUP BY "_parent_id"
        )
        INSERT INTO "posts_blocks_comments" ("_order", "_parent_id", "_path", "id", "heading")
        SELECT
          COALESCE(m.max_order, 0) + 1,
          p.id,
          'layout',
          'cmt_' || p.id::text,
          'Comments'
        FROM "posts" p
        LEFT JOIN max_orders m ON m."_parent_id" = p.id
        WHERE NOT EXISTS (
          SELECT 1 FROM "posts_blocks_comments" c WHERE c."_parent_id" = p.id
        )
        ${tenantWhere}
        ON CONFLICT ("id") DO NOTHING
      `
      const insRes = await pool.query(insertCommentsSql, allTenants ? [] : [tenantId])
      commentsInserted = insRes.rowCount ?? 0

      // Mirror into latest _posts_v version rows so opening in Payload Admin keeps the Comments block
      const vBlockTablesRes = await pool.query(`
        SELECT c1.table_name
        FROM information_schema.columns c1
        JOIN information_schema.columns c2
          ON c1.table_schema = c2.table_schema AND c1.table_name = c2.table_name
        WHERE c1.table_schema = 'public'
          AND c1.table_name LIKE '_posts_v_blocks_%'
          AND c1.column_name = '_parent_id'
          AND c2.column_name = '_order'
          AND EXISTS (
            SELECT 1 FROM information_schema.columns c3
            WHERE c3.table_schema = 'public'
              AND c3.table_name = c1.table_name
              AND c3.column_name = '_path'
          )
      `)
      const vBlockTables = vBlockTablesRes.rows
        .map((r) => String(r.table_name || ''))
        .filter((t) => /^_posts_v_blocks_[a-z0-9_]+$/.test(t))

      const vOrderUnions =
        vBlockTables.length > 0
          ? vBlockTables
              .map((t) => `SELECT "_parent_id", "_order" FROM "${t}" WHERE "_path" = 'version.layout'`)
              .join(' UNION ALL ')
          : `SELECT "_parent_id", "_order" FROM "_posts_v_blocks_comments" WHERE 1=0`

      const vTenantWhere = allTenants ? '' : 'AND v.version_tenant_id = $1'
      const insertVCommentsSql = `
        WITH vmax_orders AS (
          SELECT "_parent_id", MAX("_order") AS max_order
          FROM (${vOrderUnions}) u
          GROUP BY "_parent_id"
        )
        INSERT INTO "_posts_v_blocks_comments" ("_order", "_parent_id", "_path", "heading", "_uuid")
        SELECT
          COALESCE(m.max_order, 0) + 1,
          v.id,
          COALESCE((SELECT "_path" FROM "_posts_v_blocks_content" LIMIT 1), 'version.layout'),
          'Comments',
          'cmt_' || COALESCE(v.parent_id::text, v.id::text)
        FROM "_posts_v" v
        LEFT JOIN vmax_orders m ON m."_parent_id" = v.id
        WHERE v.latest = true
          AND NOT EXISTS (
            SELECT 1 FROM "_posts_v_blocks_comments" vc WHERE vc."_parent_id" = v.id
          )
          ${vTenantWhere}
      `
      const vInsRes = await pool.query(insertVCommentsSql, allTenants ? [] : [tenantId])
      versionCommentsInserted = vInsRes.rowCount ?? 0
    }

    // 2. Generic YouTube Channel Sync categorization backfill (e.g. Clearwater Cruisin')
    //    Tags own-channel YouTube posts into "Channel Videos" (slug: youtube-sync) while preserving
    //    curated video posts in editorial categories like "The Detour".
    if (tagChannelSync && pool) {
      let syncCatId: number | null = null
      const existingCat = await req.payload.find({
        collection: 'categories',
        where: {
          and: [
            { tenant: { equals: tenantId } },
            { slug: { equals: 'youtube-sync' } },
          ],
        },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
      if (existingCat.docs?.[0]?.id != null) {
        syncCatId = Number(existingCat.docs[0].id)
      } else {
        const createdCat = await req.payload.create({
          collection: 'categories',
          data: {
            title: 'Channel Videos',
            slug: 'youtube-sync',
            tenant: tenantId,
          } as never,
          overrideAccess: true,
        })
        syncCatId = Number(createdCat.id)
      }

      if (syncCatId && Number.isFinite(syncCatId)) {
        const tagSql = `
          WITH eligible_posts AS (
            SELECT p.id
            FROM "posts" p
            WHERE p.tenant_id = $1
              AND p.source_type = 'youtube'
              AND NOT EXISTS (
                SELECT 1
                FROM "posts_rels" pr
                JOIN "categories" c ON c.id = pr.categories_id
                WHERE pr.parent_id = p.id
                  AND pr.path = 'categories'
                  AND LOWER(c.slug) NOT IN ('videos', 'youtube-sync')
              )
              AND NOT EXISTS (
                SELECT 1
                FROM "posts_rels" pr2
                WHERE pr2.parent_id = p.id
                  AND pr2.path = 'categories'
                  AND pr2.categories_id = $2
              )
          )
          INSERT INTO "posts_rels" ("order", "parent_id", "path", "categories_id")
          SELECT
            COALESCE((SELECT MAX(r."order") FROM "posts_rels" r WHERE r.parent_id = ep.id AND r.path = 'categories'), 0) + 1,
            ep.id,
            'categories',
            $2
          FROM eligible_posts ep
        `
        const tagRes = await pool.query(tagSql, [tenantId, syncCatId])
        channelSyncTagged = tagRes.rowCount ?? 0

        // Mirror category relation into latest _posts_v_rels
        await pool
          .query(
            `
          INSERT INTO "_posts_v_rels" ("order", "parent_id", "path", "categories_id")
          SELECT
            COALESCE((SELECT MAX(vr."order") FROM "_posts_v_rels" vr WHERE vr.parent_id = v.id AND vr.path = 'version.categories'), 0) + 1,
            v.id,
            'version.categories',
            $2
          FROM "_posts_v" v
          JOIN "posts_rels" pr ON pr.parent_id = v.parent_id AND pr.path = 'categories' AND pr.categories_id = $2
          WHERE v.latest = true
            AND v.version_tenant_id = $1
            AND NOT EXISTS (
              SELECT 1 FROM "_posts_v_rels" vr2
              WHERE vr2.parent_id = v.id
                AND vr2.path = 'version.categories'
                AND vr2.categories_id = $2
            )
        `,
            [tenantId, syncCatId],
          )
          .catch(() => {})
      }
    }

    const postsRes =
      limit > 0
        ? await req.payload.find({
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
        : { docs: [] }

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
              type:
                doc.hero?.type && doc.hero.type !== 'none' && doc.hero.type !== 'lowImpact'
                  ? doc.hero.type
                  : 'mediumImpact',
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
      commentsInserted,
      versionCommentsInserted,
      channelSyncTagged,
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
