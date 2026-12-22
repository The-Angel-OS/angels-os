import {MediaLabels} from '@/components/PortalReview'
import { setRequestLocale } from 'next-intl/server'
import { getPayload } from 'payload'
import type { Where } from 'payload'
import configPromise from '@payload-config'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { requirePortalManager } from '@/utilities/requirePortalManager'
import type { MediaTypeFilter } from '@/components/MediaBrowser/MediaFilterBar'
import { MediaLibraryClient, type R2StorageStats, type SerializedMediaDoc } from './MediaLibraryClient'
import { usingR2 } from '@/utilities/mediaStorage'
import { getPortalMediaUsage } from '@/utilities/mediaQuotas'
import { headers as nextHeaders } from 'next/headers'

export const dynamic = 'force-dynamic'

const PAGE_SIZE = 30

export default async function DashboardMediaPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ q?: string; type?: string }>
}) {
  const { locale } = await params
  const { q = '', type: rawType = 'all' } = await searchParams
  setRequestLocale(locale)
  await requirePortalManager()

  const type: MediaTypeFilter =
    rawType === 'image' || rawType === 'video' || rawType === 'document' ? rawType : 'all'

  const payload = await getPayload({ config: configPromise })
  const reqHeaders = await nextHeaders()
  const { user } = await payload.auth({ headers: reqHeaders }).catch(() => ({ user: null }))
  const { tenantId, tenantFilter } = await resolveTenantFromHeaders()

  // Live Cloudflare R2 storage utilization + per-plan quota snapshot
  let storageStats: R2StorageStats | undefined
  try {
    const usage = tenantId
      ? await getPortalMediaUsage(payload, { tenantId, user }).catch(() => null)
      : null
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pool = (payload.db as any)?.pool
    if (pool?.query) {
      const [globalRes, tenantRes] = await Promise.all([
        pool.query(`
          SELECT
            COALESCE(SUM(filesize), 0)::bigint AS total_bytes,
            COUNT(*)::int AS total_files,
            COUNT(*) FILTER (WHERE mime_type LIKE 'image/%')::int AS image_count,
            COUNT(*) FILTER (WHERE mime_type LIKE 'video/%')::int AS video_count
          FROM media
        `),
        tenantId
          ? pool.query(
              `SELECT COALESCE(SUM(filesize), 0)::bigint AS tenant_bytes, COUNT(*)::int AS tenant_files FROM media WHERE tenant_id = $1`,
              [Number(tenantId)],
            )
          : Promise.resolve({ rows: [{ tenant_bytes: 0, tenant_files: 0 }] }),
      ])
      const g = globalRes?.rows?.[0] || {}
      const t = tenantRes?.rows?.[0] || {}
      storageStats = {
        usingR2,
        totalBytes: Number(g.total_bytes || 0),
        totalFiles: Number(g.total_files || 0),
        imageCount: Number(g.image_count || 0),
        videoCount: Number(g.video_count || 0),
        tenantBytes: Number(t.tenant_bytes || 0),
        tenantFiles: Number(t.tenant_files || 0),
        freeTierBytes: 10 * 1024 * 1024 * 1024, // Cloudflare R2 10 GB permanent free tier
        plan: usage?.plan,
        planLimitBytes: usage?.storage.limitBytes ?? null,
        aiVisionUsed: usage?.aiVision.used,
        aiVisionLimit: usage?.aiVision.limit ?? null,
      }
    }
  } catch {
    /* non-fatal */
  }

  const and: Where[] = [tenantFilter as Where]
  if (type === 'image') and.push({ mimeType: { like: 'image/' } })
  else if (type === 'video') and.push({ mimeType: { like: 'video/' } })
  else if (type === 'document')
    and.push({ mimeType: { not_like: 'image/' } }, { mimeType: { not_like: 'video/' } })
  if (q.trim()) and.push({ filename: { like: q.trim() } })

  const media = await payload.find({
    collection: 'media',
    where: { and },
    limit: PAGE_SIZE,
    page: 1,
    depth: 0,
    sort: '-createdAt',
    overrideAccess: true,
  })

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const initialDocs: SerializedMediaDoc[] = (media.docs || []).map((item: any) => ({
    id: item.id,
    url: String(item.url || ''),
    thumbnailURL: item.thumbnailURL ?? null,
    filename: String(item.filename || 'Untitled'),
    alt: item.alt ?? null,
    mimeType: String(item.mimeType || ''),
    filesize: typeof item.filesize === 'number' ? item.filesize : undefined,
    width: typeof item.width === 'number' ? item.width : null,
    height: typeof item.height === 'number' ? item.height : null,
  }))

  return (
    <>
    {tenantId&&<MediaLabels payload={payload} site={Number(tenantId)} files={initialDocs.map(f=>({id:f.id,filename:f.filename||'Untitled'}))}/>}
    <MediaLibraryClient
      initialDocs={initialDocs}
      initialTotalDocs={media.totalDocs}
      initialTotalPages={media.totalPages}
      initialQuery={q}
      initialType={type}
      pageSize={PAGE_SIZE}
      storageStats={storageStats}
    />
    </>
  )
}
