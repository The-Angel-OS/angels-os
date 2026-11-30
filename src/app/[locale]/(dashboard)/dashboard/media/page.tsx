import { setRequestLocale } from 'next-intl/server'
import { getPayload } from 'payload'
import type { Where } from 'payload'
import configPromise from '@payload-config'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { requirePortalManager } from '@/utilities/requirePortalManager'
import type { MediaTypeFilter } from '@/components/MediaBrowser/MediaFilterBar'
import { MediaLibraryClient, type SerializedMediaDoc } from './MediaLibraryClient'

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
  const { tenantFilter } = await resolveTenantFromHeaders()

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
    <MediaLibraryClient
      initialDocs={initialDocs}
      initialTotalDocs={media.totalDocs}
      initialTotalPages={media.totalPages}
      initialQuery={q}
      initialType={type}
      pageSize={PAGE_SIZE}
    />
  )
}
