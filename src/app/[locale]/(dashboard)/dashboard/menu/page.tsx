import { setRequestLocale } from 'next-intl/server'
import { getPayload } from 'payload'
import type { Where } from 'payload'
import configPromise from '@payload-config'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { requirePortalManager } from '@/utilities/requirePortalManager'
import { normalizeParentId, type PageTreeItem } from '@/utilities/pageTree'
import { getNavOverrides, EMPTY_NAV_OVERRIDES } from '@/utilities/navOverrides'
import { getBookableServices } from '@/config/bookableServices'
import { MenuEditorClient, type MenuSectionItem, type RecentPostItem } from './MenuEditorClient'

export const dynamic = 'force-dynamic'

export default async function DashboardMenuEditorPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  await requirePortalManager()

  const payload = await getPayload({ config: configPromise })
  const { tenant, tenantId, tenantFilter } = await resolveTenantFromHeaders()
  const prefix = locale === 'en' ? '' : `/${locale}`

  const videoPostWhere: Where = {
    or: [
      { sourceType: { in: ['youtube', 'vimeo'] } },
      { sourceUrl: { like: 'youtube.com/watch' } },
      { sourceUrl: { like: 'youtube.com/shorts/' } },
      { sourceUrl: { like: 'youtube.com/live/' } },
      { sourceUrl: { like: 'youtu.be/' } },
      { sourceUrl: { like: 'vimeo.com/' } },
    ] as Where[],
  }

  const [
    allPagesRes,
    recentPostsRes,
    navOverrides,
    postsCount,
    episodesCount,
    productsCount,
    eventsCount,
    servicesCount,
  ] = await Promise.all([
    payload.find({
      collection: 'pages',
      where: tenantFilter as Where,
      limit: 500,
      depth: 0,
      sort: 'navOrder',
      overrideAccess: true,
    }),
    payload.find({
      collection: 'posts',
      where: tenantFilter as Where,
      limit: 20,
      depth: 0,
      sort: '-updatedAt',
      overrideAccess: true,
    }),
    tenantId
      ? getNavOverrides(payload, tenantId).catch(() => EMPTY_NAV_OVERRIDES)
      : Promise.resolve(EMPTY_NAV_OVERRIDES),
    tenantId
      ? payload
          .count({
            collection: 'posts',
            where: { and: [{ tenant: { equals: tenantId } }, { _status: { equals: 'published' } }] },
            overrideAccess: true,
          })
          .catch(() => ({ totalDocs: 0 }))
      : Promise.resolve({ totalDocs: 0 }),
    tenantId
      ? payload
          .count({
            collection: 'posts',
            where: {
              and: [
                { tenant: { equals: tenantId } },
                { _status: { equals: 'published' } },
                videoPostWhere,
              ],
            },
            overrideAccess: true,
          })
          .catch(() => ({ totalDocs: 0 }))
      : Promise.resolve({ totalDocs: 0 }),
    tenantId
      ? payload
          .count({
            collection: 'products',
            where: { and: [{ tenant: { equals: tenantId } }, { _status: { equals: 'published' } }] },
            overrideAccess: true,
          })
          .catch(() => ({ totalDocs: 0 }))
      : Promise.resolve({ totalDocs: 0 }),
    tenantId
      ? payload
          .count({
            collection: 'events',
            where: { and: [{ tenant: { equals: tenantId } }, { status: { in: ['upcoming', 'live'] } }] },
            overrideAccess: true,
          })
          .catch(() => ({ totalDocs: 0 }))
      : Promise.resolve({ totalDocs: 0 }),
    tenantId
      ? payload
          .count({
            collection: 'services',
            where: { and: [{ tenant: { equals: tenantId } }, { enabled: { equals: true } }] },
            overrideAccess: true,
          })
          .catch(() => ({ totalDocs: 0 }))
      : Promise.resolve({ totalDocs: 0 }),
  ])

  const bookCount =
    servicesCount.totalDocs + getBookableServices((tenant as { slug?: string } | null)?.slug).length

  const derivedSections: MenuSectionItem[] = [
    {
      url: '/posts',
      label: 'Posts',
      icon: '📝',
      count: postsCount.totalDocs,
      countLabel: `${postsCount.totalDocs} post${postsCount.totalDocs === 1 ? '' : 's'}`,
      hint: 'Articles, blog & community updates',
    },
    {
      url: '/episodes',
      label: 'Episodes / Videos',
      icon: '🎬',
      count: episodesCount.totalDocs,
      countLabel: `${episodesCount.totalDocs} video${episodesCount.totalDocs === 1 ? '' : 's'}`,
      hint: 'YouTube & Vimeo broadcasts',
    },
    {
      url: '/shop',
      label: 'Shop',
      icon: '🛍️',
      count: productsCount.totalDocs,
      countLabel: `${productsCount.totalDocs} product${productsCount.totalDocs === 1 ? '' : 's'}`,
      hint: 'Storefront & merch catalog',
    },
    {
      url: '/events',
      label: 'Events',
      icon: '📅',
      count: eventsCount.totalDocs,
      countLabel: `${eventsCount.totalDocs} upcoming`,
      hint: 'Upcoming & live schedule',
    },
    {
      url: '/book',
      label: 'Book',
      icon: '🗓️',
      count: bookCount,
      countLabel: `${bookCount} service${bookCount === 1 ? '' : 's'}`,
      hint: 'Appointments & charters',
    },
    {
      url: '/donate',
      label: 'Donate',
      icon: '💛',
      alwaysAvailable: true,
      hint: 'Giving & support link',
    },
    {
      url: '/federation/discover',
      label: 'Discovery',
      icon: '🌐',
      alwaysAvailable: true,
      hint: 'Network directory (tucked in More by default)',
    },
  ]

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pages: PageTreeItem[] = (allPagesRes.docs || []).map((doc: any) => ({
    id: doc.id,
    title: String(doc.title || 'Untitled'),
    slug: String(doc.slug || ''),
    _status: String(doc._status || 'draft'),
    showInNav: doc.showInNav !== false,
    navLabel: doc.navLabel ? String(doc.navLabel) : null,
    navOrder: typeof doc.navOrder === 'number' ? doc.navOrder : null,
    access: String(doc.access || 'public'),
    parent: normalizeParentId(doc.parent),
    updatedAt: String(doc.updatedAt || new Date().toISOString()),
  }))

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recentPosts: RecentPostItem[] = (recentPostsRes.docs || []).map((doc: any) => ({
    id: doc.id,
    title: String(doc.title || 'Untitled'),
    slug: String(doc.slug || ''),
    _status: String(doc._status || 'draft'),
    updatedAt: String(doc.updatedAt || new Date().toISOString()),
  }))

  const {menuTargets}=await import('@/utilities/menuTargets')
  const targets=tenantId?await menuTargets(payload,Number(tenantId)).catch(()=>[]):[]
  return (
    <MenuEditorClient
      targets={targets}
      initialPages={pages}
      initialPosts={recentPosts}
      initialOverrides={navOverrides}
      dailyDefault={tenant?.slug==='clearwater-cruisin'}
      sections={derivedSections}
      prefix={prefix}
      siteName={(tenant as { branding?: { siteName?: string }; name?: string } | null)?.branding?.siteName || (tenant as { name?: string } | null)?.name || 'Portal'}
    />
  )
}
