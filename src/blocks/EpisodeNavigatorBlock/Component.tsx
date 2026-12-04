import React from 'react'
import Link from 'next/link'
import configPromise from '@payload-config'
import { getPayload } from 'payload'

import { EpisodeNavigator } from '@/components/EpisodeNavigator'
import { extractYouTubeVideoId } from '@/lib/youtube/thumbnailEnhancer'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'

export interface EpisodeNavigatorBlockProps {
  orderingMode?: 'published_date' | 'episode_number' | null
  scopeToCategory?: boolean | null
  showThumbnails?: boolean | null
  heading?: string | null
  docContext?: {
    id?: number | string
    collection?: string
    sourceUrl?: string | null
    slug?: string | null
    title?: string | null
    publishedOn?: string | null
    primaryCategoryId?: number | string | null
  }
}

interface AdjacentPost {
  id: number | string
  slug: string
  title: string
  publishedOn?: string | null
  sourceUrl?: string | null
  thumbUrl?: string | null
}

function resolvePostThumb(doc: {
  sourceUrl?: string | null
  meta?: { image?: { url?: string | null } | number | string | null } | null
}): string | null {
  const metaImg = doc.meta?.image
  if (metaImg && typeof metaImg === 'object' && metaImg.url) return metaImg.url
  const vid = extractYouTubeVideoId(doc.sourceUrl)
  return vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : null
}

export const EpisodeNavigatorBlockComponent: React.FC<EpisodeNavigatorBlockProps> = async ({
  orderingMode = 'published_date',
  scopeToCategory = true,
  showThumbnails = true,
  heading,
  docContext,
}) => {
  const slug = docContext?.slug || ''
  const title = docContext?.title || ''
  const sourceUrl = docContext?.sourceUrl || null

  // Legacy MLB numbered series mode
  if (orderingMode === 'episode_number') {
    if (!slug) return null
    return <EpisodeNavigator currentSlug={slug} currentTitle={title} sourceUrl={sourceUrl} />
  }

  // Universal Published-Date Previous / Next YouTube Video Navigator
  const { tenantId } = await resolveTenantFromHeaders()
  if (!tenantId || !docContext?.id) return null

  const payload = await getPayload({ config: configPromise })
  let currentPublishedOn = docContext.publishedOn || null
  let primaryCatId = docContext.primaryCategoryId || null

  if (!currentPublishedOn) {
    const cur = (await payload
      .findByID({
        collection: 'posts',
        id: docContext.id,
        depth: 0,
        overrideAccess: true,
      })
      .catch(() => null)) as {
      publishedOn?: string | null
      createdAt?: string | null
      categories?: Array<number | string | { id: number | string }>
    } | null
    currentPublishedOn = cur?.publishedOn || cur?.createdAt || null
    if (!primaryCatId && Array.isArray(cur?.categories) && cur.categories.length > 0) {
      const first = cur.categories[0]
      primaryCatId = typeof first === 'object' && first ? first.id : first
    }
  }

  if (!currentPublishedOn) return null

  const baseConditions: Record<string, unknown>[] = [
    { tenant: { equals: Number(tenantId) } },
    { _status: { equals: 'published' } },
    { sourceType: { equals: 'youtube' } },
    { id: { not_equals: docContext.id } },
  ]
  if (scopeToCategory !== false && primaryCatId) {
    baseConditions.push({ categories: { contains: primaryCatId } })
  }

  const [prevRes, nextRes] = await Promise.all([
    payload.find({
      collection: 'posts',
      where: {
        and: [...baseConditions, { publishedOn: { less_than: currentPublishedOn } }],
      } as never,
      sort: '-publishedOn',
      limit: 1,
      depth: 1,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'posts',
      where: {
        and: [...baseConditions, { publishedOn: { greater_than: currentPublishedOn } }],
      } as never,
      sort: 'publishedOn',
      limit: 1,
      depth: 1,
      overrideAccess: true,
    }),
  ])

  const mapDoc = (raw: unknown): AdjacentPost | null => {
    const d = raw as {
      id?: number | string
      slug?: string
      title?: string
      publishedOn?: string | null
      sourceUrl?: string | null
      meta?: { image?: { url?: string | null } | number | string | null } | null
    } | null
    if (!d?.slug || !d.id) return null
    return {
      id: d.id,
      slug: d.slug,
      title: d.title || d.slug,
      publishedOn: d.publishedOn,
      sourceUrl: d.sourceUrl,
      thumbUrl: resolvePostThumb(d),
    }
  }

  const prevPost = mapDoc(prevRes.docs[0])
  const nextPost = mapDoc(nextRes.docs[0])
  if (!prevPost && !nextPost) return null

  return (
    <div className="container my-6">
      <div className="rounded-xl border border-border bg-card/70 p-4 shadow-sm space-y-3">
        {heading && (
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {heading}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {prevPost ? (
            <Link
              href={`/posts/${prevPost.slug}`}
              className="group flex items-center gap-3 rounded-lg border border-border bg-background/70 p-2.5 transition hover:border-primary/60"
            >
              {showThumbnails !== false && prevPost.thumbUrl && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={prevPost.thumbUrl}
                  alt={prevPost.title}
                  className="h-14 w-24 shrink-0 rounded object-cover"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground group-hover:text-primary">
                  ◀ Previous Video
                </div>
                <div className="mt-0.5 text-sm font-semibold text-foreground line-clamp-2">
                  {prevPost.title}
                </div>
              </div>
            </Link>
          ) : (
            <div className="flex items-center rounded-lg border border-border/50 bg-muted/20 p-3 text-xs text-muted-foreground">
              Beginning of video archive
            </div>
          )}

          {nextPost ? (
            <Link
              href={`/posts/${nextPost.slug}`}
              className="group flex flex-row-reverse items-center gap-3 rounded-lg border border-border bg-background/70 p-2.5 text-right transition hover:border-primary/60"
            >
              {showThumbnails !== false && nextPost.thumbUrl && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={nextPost.thumbUrl}
                  alt={nextPost.title}
                  className="h-14 w-24 shrink-0 rounded object-cover"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground group-hover:text-primary">
                  Next Video ▶
                </div>
                <div className="mt-0.5 text-sm font-semibold text-foreground line-clamp-2">
                  {nextPost.title}
                </div>
              </div>
            </Link>
          ) : (
            <div className="flex items-center justify-end rounded-lg border border-border/50 bg-muted/20 p-3 text-right text-xs text-muted-foreground">
              Latest video in archive
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
