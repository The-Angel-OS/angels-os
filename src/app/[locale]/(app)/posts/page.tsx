import configPromise from '@payload-config'
import { getPayload, type Where } from 'payload'
import type { Metadata } from 'next'
import type { PaginatedDocs } from 'payload'
import React from 'react'
import Link from 'next/link'

import type { Post } from '@/payload-types'
import { POSTS_PER_PAGE } from '@/components/CollectionArchive'
import { InfiniteArchiveGrid } from '@/components/CollectionArchive/InfiniteArchiveGrid'
import type { PostCardData } from '@/components/CollectionArchive/PostCard'
import { CollectionHero } from '@/components/CollectionHero'
import { PageRange } from '@/components/PageRange'
import { Pagination } from '@/components/Pagination'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { tenantHeroImage } from '@/utilities/tenantHeroImage'

export async function generateMetadata(): Promise<Metadata> {
  const { tenant } = await resolveTenantFromHeaders()
  const siteName = tenant?.branding?.siteName || tenant?.name || 'Angel OS'
  return {
    title: 'Posts',
    description: `Stories, social updates, and insights from ${siteName}.`,
  }
}

type SearchParams = { [key: string]: string | string[] | undefined }

type Props = {
  searchParams: Promise<SearchParams>
}

interface PortalCategoryPill {
  id: number | string
  title: string
  slug: string
}

/**
 * Posts listing page — infinite-scroll enabled and tenant-aware:
 *   - Supports `?category=<slug>`, `?view=all`, and `?q=<search>`.
 *   - When a portal defines `social-posts` (like MLB), `/posts` scopes by default
 *     to `social-posts` so Shows (/shows) and Database (/database) stay distinct.
 *   - When a portal defines `youtube-sync` ("Channel Videos", e.g. Clearwater Cruisin'),
 *     `/posts` hides automated YouTube channel uploads by default so articles & curated
 *     series (like "The Detour") stay front-and-center, while exposing 1-click pills
 *     for `Channel Videos` and `All Posts`.
 */
export default async function PostsPage({ searchParams }: Props) {
  const {
    q: searchValue,
    page: pageParam,
    category: catParam,
    view: viewParam,
    sourceTypes: sourceTypesParam,
  } = (await searchParams) || {}
  const pageRaw = Array.isArray(pageParam) ? pageParam[0] : pageParam
  const page = Math.max(1, Number.parseInt(pageRaw || '1', 10) || 1)
  const q = typeof searchValue === 'string' && searchValue.trim() ? searchValue.trim() : undefined
  const categorySlug =
    typeof catParam === 'string' && catParam.trim() ? catParam.trim() : undefined
  const viewMode = typeof viewParam === 'string' && viewParam.trim() ? viewParam.trim() : undefined
  const sourceTypesRaw = Array.isArray(sourceTypesParam) ? sourceTypesParam[0] : sourceTypesParam
  const sourceTypes =
    typeof sourceTypesRaw === 'string' && sourceTypesRaw.trim()
      ? sourceTypesRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : []

  let posts: PaginatedDocs<Post> | null = null
  let heroImage: string | null = null
  let isSocialScoped = false
  let isHidingChannelSync = false
  let activeCategoryTitle: string | null = null
  let resolvedTenantId: number | string | null = null
  let categoryFilterId: number | string | null = null
  let excludeCategoryIds: Array<number | string> = []
  let portalCategories: PortalCategoryPill[] = []
  let youtubeSyncCategory: PortalCategoryPill | null = null

  try {
    const payload = await getPayload({ config: configPromise })
    const { tenantFilter, tenant } = await resolveTenantFromHeaders()
    resolvedTenantId = tenant?.id ?? null
    heroImage = tenantHeroImage(tenant, 'posts')

    if (tenant?.id != null) {
      const allCats = await payload.find({
        collection: 'categories',
        where: { tenant: { equals: tenant.id } },
        limit: 40,
        depth: 0,
        sort: 'title',
        overrideAccess: true,
      })
      for (const doc of (allCats.docs || []) as Array<{
        id: number | string
        title?: string | null
        slug?: string | null
      }>) {
        if (doc.slug && doc.title) {
          const pill = { id: doc.id, title: doc.title, slug: doc.slug }
          portalCategories.push(pill)
          if (doc.slug === 'youtube-sync') {
            youtubeSyncCategory = pill
          }
        }
      }
    }

    let categoryMiss = false

    if (categorySlug) {
      const matched = portalCategories.find((c) => c.slug === categorySlug)
      if (matched) {
        categoryFilterId = matched.id
        activeCategoryTitle = matched.title
      } else {
        const catRes = await payload.find({
          collection: 'categories',
          where: {
            and: [
              { slug: { equals: categorySlug } },
              ...(tenant?.id != null ? [{ tenant: { equals: tenant.id } }] : []),
            ],
          },
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })
        const found = catRes.docs?.[0] as { id?: number | string; title?: string } | undefined
        if (found?.id != null) {
          categoryFilterId = found.id
          activeCategoryTitle = found.title || categorySlug
        } else {
          categoryMiss = true
        }
      }
    } else if (tenant?.id != null && viewMode !== 'all') {
      const socialCat = portalCategories.find((c) => c.slug === 'social-posts')
      if (socialCat) {
        categoryFilterId = socialCat.id
        isSocialScoped = true
      } else if (youtubeSyncCategory) {
        excludeCategoryIds = [youtubeSyncCategory.id]
        isHidingChannelSync = true
      }
    }

    const postWhereConditions: Where[] = [
      { _status: { equals: 'published' } },
      tenantFilter,
      ...(sourceTypes.length > 0 ? ([{ sourceType: { in: sourceTypes } }] as Where[]) : []),
      ...(categoryMiss
        ? ([{ categories: { in: [-1] } }] as Where[])
        : categoryFilterId != null
          ? ([{ categories: { in: [categoryFilterId] } }] as Where[])
          : excludeCategoryIds.length > 0
            ? ([{ categories: { not_in: excludeCategoryIds } }] as Where[])
            : []),
      ...(q
        ? ([
            {
              or: [
                { title: { like: q } },
                { slug: { like: q } },
                { 'geo.locationName': { like: q } },
              ] as Where[],
            },
          ] as Where[])
        : []),
    ]

    posts = (await payload.find({
      collection: 'posts',
      draft: false,
      depth: 2,
      limit: POSTS_PER_PAGE,
      overrideAccess: true,
      pagination: true,
      page,
      where: {
        and: postWhereConditions,
      },
      select: {
        title: true,
        slug: true,
        publishedOn: true,
        durationSeconds: true,
        videoMeta: true,
        meta: true,
        hero: true,
        categories: true,
        sourceUrl: true,
        sourceType: true,
        access: true,
      },
      sort: '-publishedOn',
    })) as unknown as PaginatedDocs<Post>
  } catch (err) {
    console.error('[PostsPage] Query failed:', err)
  }

  const editorialCategories = portalCategories.filter(
    (c) => c.slug !== 'youtube-sync' && c.slug !== 'social-posts',
  )

  return (
    <div className="container py-8">
      <CollectionHero
        title={activeCategoryTitle || 'Posts'}
        subtitle={
          isSocialScoped
            ? 'Social posts, community updates & creator dispatches'
            : isHidingChannelSync
              ? 'Articles, field notes & curated video features'
              : 'Stories, updates, and insights'
        }
        icon="📝"
        image={heroImage}
      />

      {/* Category & Channel-Sync Filter Pills */}
      {(youtubeSyncCategory || editorialCategories.length > 0) && !isSocialScoped && (
        <div className="mt-6 flex flex-wrap items-center gap-2 text-xs">
          <Link
            href="/posts"
            className={`rounded-full border px-3 py-1.5 font-semibold transition ${
              !categorySlug && viewMode !== 'all'
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            {youtubeSyncCategory ? 'Articles & Curated' : 'Latest'}
          </Link>

          {editorialCategories.slice(0, 10).map((cat) => (
            <Link
              key={cat.slug}
              href={`/posts?category=${encodeURIComponent(cat.slug)}`}
              className={`rounded-full border px-3 py-1.5 font-semibold transition ${
                categorySlug === cat.slug
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              {cat.title}
            </Link>
          ))}

          {youtubeSyncCategory && (
            <>
              <Link
                href={`/posts?category=${encodeURIComponent(youtubeSyncCategory.slug)}`}
                className={`rounded-full border px-3 py-1.5 font-semibold transition ${
                  categorySlug === youtubeSyncCategory.slug
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {youtubeSyncCategory.title}
              </Link>
              <Link
                href="/posts?view=all"
                className={`rounded-full border px-3 py-1.5 font-semibold transition ${
                  !categorySlug && viewMode === 'all'
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                All Posts
              </Link>
            </>
          )}
        </div>
      )}

      <div className="my-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <form method="GET" action="/posts" className="relative w-full max-w-md">
          {categorySlug && <input type="hidden" name="category" value={categorySlug} />}
          {viewMode && <input type="hidden" name="view" value={viewMode} />}
          <input
            type="search"
            name="q"
            defaultValue={q || ''}
            placeholder="Search articles, transcripts, and updates..."
            className="w-full rounded-md border border-border bg-background px-4 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
          />
          <button
            type="submit"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground hover:text-foreground"
          >
            Search
          </button>
        </form>

        {posts && (
          <PageRange
            collection="posts"
            currentPage={posts.page}
            limit={POSTS_PER_PAGE}
            totalDocs={posts.totalDocs}
          />
        )}
      </div>

      {(q || categorySlug || viewMode === 'all') && (
        <p className="mb-6 text-sm text-muted-foreground">
          {activeCategoryTitle && (
            <>
              Category: <span className="font-semibold text-foreground">{activeCategoryTitle}</span>
              {q ? ' · ' : ' '}
            </>
          )}
          {q && (
            <>
              Showing results for <span className="font-semibold text-foreground">&quot;{q}&quot;</span>{' '}
            </>
          )}
          &mdash;{' '}
          <Link href="/posts" className="underline hover:text-foreground">
            Reset view
          </Link>
        </p>
      )}

      {!posts || posts.docs?.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/50 p-12 text-center">
          <p className="mb-4 text-4xl">✍️</p>
          <p className="text-lg font-medium text-foreground">
            {q || categorySlug
              ? 'No matching posts found'
              : isSocialScoped
                ? 'Social posts feed ready'
                : 'Your blog awaits'}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {q || categorySlug
              ? 'Try searching with different keywords or clearing filters.'
              : isSocialScoped
                ? 'Social media dispatches and community announcements will appear here. Video investigations live under Shows, and places/topics live in the Database.'
                : 'No posts yet — check back soon, or head to the dashboard to create your first one.'}
          </p>
          {q || categorySlug ? (
            <Link
              href="/posts"
              className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              View All Posts
            </Link>
          ) : isSocialScoped ? (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/shows"
                className="inline-block rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Browse Shows &amp; Episodes
              </Link>
              <Link
                href="/database"
                className="inline-block rounded-md border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
              >
                Explore Database
              </Link>
            </div>
          ) : (
            <Link
              href="/dashboard/posts"
              className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Go to Dashboard
            </Link>
          )}
        </div>
      ) : (
        <>
          <InfiniteArchiveGrid
            key={`${resolvedTenantId ?? ''}:${categorySlug ?? ''}:${viewMode ?? ''}:${sourceTypes.join(',')}:${q ?? ''}:${posts.page ?? 1}`}
            initialPosts={posts.docs as unknown as PostCardData[]}
            initialPage={posts.page ?? 1}
            totalPages={posts.totalPages ?? 1}
            totalDocs={posts.totalDocs ?? posts.docs.length}
            limit={POSTS_PER_PAGE}
            columns={3}
            showCategories
            basePath="/posts"
            disableContainer
            feedParams={{
              tenantId: resolvedTenantId,
              ...(categoryFilterId != null ? { categoryIds: [categoryFilterId] } : {}),
              ...(categoryFilterId == null && excludeCategoryIds.length > 0
                ? { excludeCategoryIds }
                : {}),
              ...(sourceTypes.length > 0 ? { sourceTypes } : {}),
              q,
            }}
          />
          {posts.totalPages > 1 && posts.page && (
            <noscript>
              <div className="mt-8">
                <Pagination
                  basePath="/posts"
                  useQueryParam={Boolean(q || categorySlug || viewMode)}
                  queryParams={{ category: categorySlug, q, view: viewMode }}
                  page={posts.page}
                  totalPages={posts.totalPages}
                />
              </div>
            </noscript>
          )}
        </>
      )}
    </div>
  )
}
