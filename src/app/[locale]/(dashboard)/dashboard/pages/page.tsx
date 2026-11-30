import { setRequestLocale } from 'next-intl/server'
import { getPayload } from 'payload'
import type { Where } from 'payload'
import configPromise from '@payload-config'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import Link from 'next/link'
import { requirePortalManager } from '@/utilities/requirePortalManager'
import { resolvePageSize } from '@/utilities/pageSize'
import { normalizeParentId, type PageTreeItem } from '@/utilities/pageTree'
import { getNavOverrides, EMPTY_NAV_OVERRIDES } from '@/utilities/navOverrides'
import { getBookableServices } from '@/config/bookableServices'
import { ListControls } from '../_components/ListControls'
import { Pager } from '../_components/Pager'
import { PageTreeEditor } from './PageTreeEditor'
import { DerivedSectionsPanel, type DerivedSectionMeta } from './DerivedSectionsPanel'

export const dynamic = 'force-dynamic'

const STATUS_TABS = [
  { key: 'all', label: 'All' },
  { key: 'published', label: 'Published' },
  { key: 'draft', label: 'Drafts' },
]

export default async function DashboardPagesPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ q?: string; status?: string; page?: string; limit?: string; view?: string }>
}) {
  const { locale } = await params
  const { q = '', status = 'all', page: pageParam, limit: limitParam, view: viewParam } = await searchParams
  setRequestLocale(locale)
  await requirePortalManager()

  const payload = await getPayload({ config: configPromise })
  const { tenant, tenantId, tenantFilter } = await resolveTenantFromHeaders()
  const prefix = locale === 'en' ? '' : `/${locale}`

  // Default to the unified Site Menu Studio (DNN/Oqtane Page-Tree + Derived Sections)
  // unless the user explicitly switches to flat list or uses pagination params.
  const activeView: 'tree' | 'list' =
    viewParam === 'list' ? 'list' : viewParam === 'tree' ? 'tree' : pageParam ? 'list' : 'tree'

  if (activeView === 'tree') {
    const videoPostWhere: Where = {
      or: [
        { sourceType: { in: ['youtube', 'vimeo'] } },
        { sourceUrl: { like: 'youtube.com' } },
        { sourceUrl: { like: 'youtu.be' } },
      ] as Where[],
    }

    const [
      allPagesRes,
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
      tenantId ? getNavOverrides(payload, tenantId).catch(() => EMPTY_NAV_OVERRIDES) : Promise.resolve(EMPTY_NAV_OVERRIDES),
      tenantId
        ? payload.count({
            collection: 'posts',
            where: { and: [{ tenant: { equals: tenantId } }, { _status: { equals: 'published' } }] },
            overrideAccess: true,
          }).catch(() => ({ totalDocs: 0 }))
        : Promise.resolve({ totalDocs: 0 }),
      tenantId
        ? payload.count({
            collection: 'posts',
            where: {
              and: [
                { tenant: { equals: tenantId } },
                { _status: { equals: 'published' } },
                videoPostWhere,
              ],
            },
            overrideAccess: true,
          }).catch(() => ({ totalDocs: 0 }))
        : Promise.resolve({ totalDocs: 0 }),
      tenantId
        ? payload.count({
            collection: 'products',
            where: { and: [{ tenant: { equals: tenantId } }, { _status: { equals: 'published' } }] },
            overrideAccess: true,
          }).catch(() => ({ totalDocs: 0 }))
        : Promise.resolve({ totalDocs: 0 }),
      tenantId
        ? payload.count({
            collection: 'events',
            where: { and: [{ tenant: { equals: tenantId } }, { status: { in: ['upcoming', 'live'] } }] },
            overrideAccess: true,
          }).catch(() => ({ totalDocs: 0 }))
        : Promise.resolve({ totalDocs: 0 }),
      tenantId
        ? payload.count({
            collection: 'services',
            where: { and: [{ tenant: { equals: tenantId } }, { enabled: { equals: true } }] },
            overrideAccess: true,
          }).catch(() => ({ totalDocs: 0 }))
        : Promise.resolve({ totalDocs: 0 }),
    ])

    const bookCount =
      servicesCount.totalDocs + getBookableServices((tenant as { slug?: string } | null)?.slug).length

    const derivedSections: DerivedSectionMeta[] = [
      {
        url: '/posts',
        label: 'Posts',
        icon: '📝',
        count: postsCount.totalDocs,
        countLabel: `${postsCount.totalDocs} post${postsCount.totalDocs === 1 ? '' : 's'}`,
        hint: 'Auto-populates latest articles',
      },
      {
        url: '/episodes',
        label: 'Episodes',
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
        hint: 'Catalog & storefronts',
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
        label: 'Discover',
        icon: '🌐',
        alwaysAvailable: true,
        hint: 'Network directory link',
      },
    ]

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const treeItems: PageTreeItem[] = (allPagesRes.docs || []).map((doc: any) => ({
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

    return (
      <div>
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">Site Menu Studio</h1>
            <p className="text-sm text-muted-foreground">
              {allPagesRes.totalDocs} page{allPagesRes.totalDocs !== 1 ? 's' : ''} · Drag pages to nest on the left, pin/hide/order derived sections on the right
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-md border border-border bg-muted/40 p-0.5 text-xs">
              <Link
                href={`${prefix}/dashboard/pages?view=tree`}
                className="rounded px-2.5 py-1 font-medium bg-background text-foreground shadow-sm"
              >
                🌳 Menu Studio
              </Link>
              <Link
                href={`${prefix}/dashboard/pages?view=list`}
                className="rounded px-2.5 py-1 font-medium text-muted-foreground hover:text-foreground"
              >
                ☰ Flat List
              </Link>
            </div>
            <Link
              href="/admin/collections/pages/create?returnTo=/dashboard/pages&returnLabel=Pages"
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              New Page
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_390px] items-start">
          <div className="min-w-0">
            {treeItems.length === 0 ? (
              <EmptyPagesState />
            ) : (
              <PageTreeEditor initialPages={treeItems} prefix={prefix} />
            )}
          </div>
          <DerivedSectionsPanel
            initialOverrides={navOverrides}
            sections={derivedSections}
          />
        </div>
      </div>
    )
  }

  // Flat List View (paginated)
  const pageSize = resolvePageSize(limitParam)
  const page = Math.max(1, Number(pageParam) || 1)

  const and: Where[] = [tenantFilter as Where]
  if (status === 'published' || status === 'draft') and.push({ _status: { equals: status } })
  if (q.trim()) and.push({ title: { like: q.trim() } })

  const pages = await payload.find({
    collection: 'pages',
    where: { and },
    limit: pageSize,
    page,
    depth: 0,
    sort: '-updatedAt',
    overrideAccess: true,
  })
  const hasFilter = !!(q || status !== 'all')

  const statusColors: Record<string, string> = {
    published: 'bg-green-500 text-white',
    draft: 'bg-yellow-500 text-black',
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Pages</h1>
          <p className="text-sm text-muted-foreground">
            {pages.totalDocs} page{pages.totalDocs !== 1 ? 's' : ''} total
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-md border border-border bg-muted/40 p-0.5 text-xs">
            <Link
              href={`${prefix}/dashboard/pages?view=tree`}
              className="rounded px-2.5 py-1 font-medium text-muted-foreground hover:text-foreground"
            >
              🌳 Tree &amp; Menu
            </Link>
            <Link
              href={`${prefix}/dashboard/pages?view=list`}
              className="rounded px-2.5 py-1 font-medium bg-background text-foreground shadow-sm"
            >
              ☰ Flat List
            </Link>
          </div>
          <Link
            href="/admin/collections/pages/create?returnTo=/dashboard/pages&returnLabel=Pages"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            New Page
          </Link>
        </div>
      </div>

      {(pages.totalDocs > 0 || hasFilter) && (
        <ListControls searchPlaceholder="Search pages…" tabParam="status" tabs={STATUS_TABS} />
      )}

      {pages.totalDocs === 0 && hasFilter ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/10 p-12 text-center">
          <h3 className="mb-2 text-lg font-semibold">No pages match your filters</h3>
          <p className="text-sm text-muted-foreground">Try a different search term or status.</p>
        </div>
      ) : pages.totalDocs === 0 ? (
        <EmptyPagesState />
      ) : (
        <>
          <div className="space-y-2">
            {/* eslint-disable-next-line @typescript-eslint/no-explicit-any */}
            {pages.docs.map((pageDoc: any) => {
              const docStatus = pageDoc._status || 'draft'
              return (
                <div
                  key={pageDoc.id}
                  className="flex items-center gap-4 rounded-lg border border-border bg-card p-4"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-muted text-lg">
                    {pageDoc.slug === 'home' ? '🏠' : '📄'}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-sm font-semibold">
                        {pageDoc.title || 'Untitled'}
                      </h3>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${statusColors[docStatus] || 'bg-gray-500 text-white'}`}
                      >
                        {docStatus}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      /{pageDoc.slug || ''}
                      {' · Updated '}
                      {new Date(pageDoc.updatedAt).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {docStatus === 'published' && pageDoc.slug && (
                      <Link
                        href={`${prefix}/${pageDoc.slug}`}
                        className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                      >
                        View
                      </Link>
                    )}
                    <Link
                      href={`/admin/collections/pages/${pageDoc.id}?returnTo=/dashboard/pages&returnLabel=Pages`}
                      className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                    >
                      Edit
                    </Link>
                  </div>
                </div>
              )
            })}
          </div>
          <Pager page={pages.page || 1} totalPages={pages.totalPages} />
        </>
      )}
    </div>
  )
}

function EmptyPagesState() {
  return (
    <div className="rounded-lg border border-dashed border-border bg-muted/10 p-12 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-primary/10">
        <svg className="h-7 w-7 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M19 20H5a2 2 0 01-2-2V6a2 2 0 012-2h10a2 2 0 012 2v1m2 13a2 2 0 01-2-2V7m2 13a2 2 0 002-2V9a2 2 0 00-2-2h-2m-4-3H9M7 16h6M7 8h6v4H7V8z"
          />
        </svg>
      </div>
      <h3 className="mb-2 text-lg font-semibold">Build your site, one page at a time</h3>
      <p className="mb-6 text-sm text-muted-foreground max-w-md mx-auto">
        Pages are the building blocks of your website. Start with a homepage and add more as your site grows.
      </p>
      <div className="flex flex-col items-center gap-3">
        <Link
          href="/admin/collections/pages/create?returnTo=/dashboard/pages&returnLabel=Pages"
          className="inline-flex items-center gap-2 rounded-md bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
        >
          Create Your First Page
        </Link>
        <Link
          href="/dashboard/spaces"
          className="inline-flex items-center gap-2 rounded-md border border-border px-4 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z"
            />
          </svg>
          Ask LEO: &quot;Help me design my site layout&quot;
        </Link>
      </div>
    </div>
  )
}
