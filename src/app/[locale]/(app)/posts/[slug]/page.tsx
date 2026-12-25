import {ClearwaterToday} from '@/components/shop/ClearwaterToday'
import type { Metadata } from 'next'
import type { Post } from '@/payload-types'

import { RenderBlocks } from '@/blocks/RenderBlocks'
import { RenderHero } from '@/heros/RenderHero'
import { generateMeta } from '@/utilities/generateMeta'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { draftMode, headers } from 'next/headers'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { canViewPage } from '@/utilities/pageAccess'
import { MembersOnlyGate } from '@/components/MembersOnlyGate'
import React from 'react'

import { notFound } from 'next/navigation'
import { CollectionArchive } from '@/components/CollectionArchive'
import { EpisodeNavigatorBlockComponent } from '@/blocks/EpisodeNavigatorBlock/Component'
import { VideoEmbed } from '@/components/VideoEmbed'
import { YouTubeWatchPane } from '@/components/YouTubeWatchPane'
import { normalizeTranscriptSegments } from '@/utilities/transcriptUtils'
import { YouTubeThumbnailUpdater } from '@/components/YouTubeThumbnailUpdater'
import { computeEmbedUrl } from '@/utilities/computeEmbedUrl'
import { canManagePortal } from '@/utilities/canManagePortal'
import {
  getThumbnailEnhancerLedger,
  parseDashcamDateAndTitle,
} from '@/lib/youtube/thumbnailEnhancer'
import { getYouTubeLocalizationsLedger } from '@/lib/youtube/youtubeLocalizations'
import { watchVideo } from '@/utilities/videoSeo'
import { JsonLd } from '@/components/JsonLd'
import { articleJsonLd, breadcrumbJsonLd } from '@/utilities/structuredData'
import { originFromHeaders } from '@/utilities/originFromHeaders'

// NOTE: generateStaticParams removed — this page uses headers() + draftMode()
// which makes it dynamic. SSG conflicts with dynamic functions and causes 500s.

type Args = {
  params: Promise<{ slug: string }>
}

export default async function PostPage({ params }: Args) {
  const { slug } = await params
  const post = await queryPostBySlug({ slug })

  if (!post) return notFound()

  // Membership gate. Deliberately AFTER the lookup, so a gated post gives a join
  // prompt rather than a 404 — a locked door you can see is what converts; a
  // missing page just looks broken.
  const access = (post as { access?: string }).access
  if (access && access !== 'public') {
    const { tenantId } = await resolveTenantFromHeaders()
    const payload = await getPayload({ config: configPromise })
    const { user } = await payload.auth({ headers: await headers() })
    if (!(await canViewPage(payload, access, user, tenantId))) {
      const metaImg =
        post.meta?.image && typeof post.meta.image === 'object' ? post.meta.image.url : null
      const heroImg =
        post.hero?.media && typeof post.hero.media === 'object' ? post.hero.media.url : null
      const ytThumb =
        post.sourceUrl && (post.sourceType === 'youtube' || post.sourceUrl.includes('youtu'))
          ? (() => {
              const em = computeEmbedUrl(post.sourceUrl)
              return em?.provider === 'youtube' && em.videoId
                ? `https://i.ytimg.com/vi/${em.videoId}/hqdefault.jpg`
                : null
            })()
          : null

      return (
        <MembersOnlyGate
          access={access}
          isAuthenticated={Boolean(user)}
          path={`/posts/${slug}`}
          title={String(post.title || '')}
          thumbnailUrl={metaImg || heroImg || ytThumb}
          description={typeof post.meta?.description === 'string' ? post.meta.description : null}
        />
      )
    }
  }

  const { hero, layout, id, relatedPosts, title, publishedOn, categories, sourceUrl, sourceType } = post
  const { tenant, tenantId } = await resolveTenantFromHeaders()
  const isMlbTenant = tenant?.slug === 'mlb' || tenant?.slug === 'sls'
  // Frame an embedded video (YouTube/Vimeo) between the hero and the body when the
  // post carries one — e.g. a travel vlogger's post: first photo = hero, their video
  // framed here, their photos in the gallery block below.
  const video =
    sourceUrl && (sourceType === 'youtube' || sourceType === 'vimeo')
      ? computeEmbedUrl(sourceUrl)
      : null

  // Portal managers get the collapsible 5-stage YouTube Studio Cockpit right below YouTube embeds.
  let ytUpdaterProps: {
    tenantId: number
    postId: number | string
    videoId: string
    initialVideoTitle: string
    initialHeadline: string
    initialDateBadge: string
    initialVibeTag?: string
    initiallyEnhanced: boolean
    initialHasTranscript: boolean
    initialHasDescription: boolean
    initialHasDigest: boolean
    initialIsLocalized: boolean
    defaultDigestPreset: 'trip_memoir' | 'history_dossier' | 'creator_doc'
  } | null = null

  if (video?.provider === 'youtube' && video.videoId && tenantId) {
    try {
      const payload = await getPayload({ config: configPromise })
      const { user } = await payload.auth({ headers: await headers() })
      if (user && (await canManagePortal(payload, user, tenantId))) {
        const parsed = parseDashcamDateAndTitle(String(title || ''), publishedOn)
        const [ledger, locLedger] = await Promise.all([
          getThumbnailEnhancerLedger(payload, tenantId),
          getYouTubeLocalizationsLedger(payload, tenantId),
        ])
        const blocks = Array.isArray(layout) ? (layout as Array<{ blockType?: string; blockName?: string }>) : []
        const hasTranscript = blocks.some((b) => b?.blockType === 'transcript')
        const hasDescription = blocks.some((b) => b?.blockName === 'youtube-reciprocal-description')
        const hasDigest = blocks.some((b) => b?.blockName === 'chronicle-report')
        ytUpdaterProps = {
          tenantId: Number(tenantId),
          postId: id,
          videoId: video.videoId,
          initialVideoTitle: String(title || ''),
          initialHeadline: parsed.headline,
          initialDateBadge: parsed.dateBadge,
          initialVibeTag: parsed.vibeTag,
          initiallyEnhanced: Boolean(ledger.processed?.[video.videoId]),
          initialHasTranscript: hasTranscript,
          initialHasDescription: hasDescription,
          initialHasDigest: hasDigest,
          initialIsLocalized: Boolean(locLedger.localized?.[video.videoId]),
          defaultDigestPreset: isMlbTenant ? 'history_dossier' : 'trip_memoir',
        }
      }
    } catch {
      // Never block public post rendering if auth/ledger check fails
    }
  }
  // relatedPosts arrive at the post's depth (1), so each related post's own image
  // relations (meta.image / hero.media — one level deeper) come back as raw IDs,
  // and the cards render "No image". Re-fetch the related posts at depth 2 so
  // their thumbnails resolve. (Deepens only these few cards, not the main layout.)
  const related = await loadRelatedPosts(relatedPosts)

  const cats = (categories ?? [])
    .map((c) => (typeof c === 'object' && c != null ? c.title : null))
    .filter(Boolean)

  const origin = await originFromHeaders()
  const path = `/posts/${slug}`

  const layoutBlocks = Array.isArray(layout)
    ? (layout as Array<{ blockType?: string; blockName?: string; segments?: unknown; fullText?: string | null }>)
    : []
  const hasExplicitNavigatorBlock = layoutBlocks.some((b) => b?.blockType === 'episodeNavigator')
  const hasExplicitYouTubeControlsBlock = layoutBlocks.some(
    (b) => b?.blockType === 'youtubeControls',
  )
  const firstTranscriptBlock = layoutBlocks.find((b) => b?.blockType === 'transcript')
  const hasTranscriptBlock = Boolean(firstTranscriptBlock)
  const watchPaneTranscriptSegments = firstTranscriptBlock
    ? normalizeTranscriptSegments(firstTranscriptBlock.segments, firstTranscriptBlock.fullText)
    : []
  const postDurationSeconds = (post as { durationSeconds?: number | null }).durationSeconds ?? null
  const postVideoMeta = (post as { videoMeta?: Record<string, unknown> | null }).videoMeta ?? null
  const hasDescriptionBlock = layoutBlocks.some(
    (b) => b?.blockName === 'youtube-reciprocal-description',
  )
  const hasDigestBlock = layoutBlocks.some((b) => b?.blockName === 'chronicle-report')
  const primaryCategoryId =
    Array.isArray(categories) && categories.length > 0
      ? typeof categories[0] === 'object' && categories[0]
        ? categories[0].id
        : categories[0]
      : null

  const postDocContext = {
    id,
    collection: 'posts' as const,
    sourceUrl,
    slug,
    title: String(title || ''),
    publishedOn: publishedOn || null,
    primaryCategoryId,
    hasTranscript: hasTranscriptBlock,
    hasDescription: hasDescriptionBlock,
    hasDigest: hasDigestBlock,
  }

  return (
    <article className="pt-16 pb-24">
      <JsonLd
        data={[
          articleJsonLd(post as never, origin, path),
          watchVideo(post),
          breadcrumbJsonLd(origin, [
            { name: 'Posts', path: '/posts' },
            { name: String(title), path },
          ]),
        ]}
      />
      {/* Post header — always show title & date even when hero type is "none" */}
      <div className="container mb-8">
        {cats.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-3">
            {cats.map((cat) => (
              <span key={cat} className="text-xs uppercase tracking-wider text-primary font-medium">
                {cat}
              </span>
            ))}
          </div>
        )}
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-balance [overflow-wrap:anywhere]">{title}</h1>
        {publishedOn && (
          <time className="mt-2 block text-sm text-muted-foreground" dateTime={publishedOn}>
            {new Date(publishedOn).toLocaleDateString('en-US', {
              year: 'numeric',
              month: 'long',
              day: 'numeric',
            })}
          </time>
        )}
      </div>
      {(() => {
        // Non-video posts always display their generated or assigned hero/meta cover image
        // even when hero.type was defaulted to "none" or "lowImpact" (which ignores media).
        const fallbackBannerMedia =
          !video && (!hero?.type || hero.type === 'none' || hero.type === 'lowImpact')
            ? (hero?.media && typeof hero.media === 'object'
                ? hero.media
                : post.meta?.image && typeof post.meta.image === 'object'
                  ? post.meta.image
                  : null)
            : null
        if (fallbackBannerMedia) {
          return (
            <RenderHero
              {...(hero || {})}
              postCover
              type="mediumImpact"
              media={fallbackBannerMedia as never}
            />
          )
        }
        return <RenderHero {...hero} postCover />
      })()}
      {video?.provider === 'youtube' && video.videoId ? (
        <div className="container my-8">
          <YouTubeWatchPane
            tenantId={Number(tenantId)} postId={Number(id)}
            videoId={video.videoId}
            title={String(title || '')}
            sourceUrl={sourceUrl}
            durationSeconds={postDurationSeconds}
            videoMeta={postVideoMeta}
            transcriptSegments={watchPaneTranscriptSegments}
          />
        </div>
      ) : video?.embedUrl ? (
        <div className="container my-8">
          <VideoEmbed embedUrl={video.embedUrl} provider={video.provider} title={title} />
        </div>
      ) : null}
      {ytUpdaterProps && !hasExplicitYouTubeControlsBlock && (
        <YouTubeThumbnailUpdater {...ytUpdaterProps} />
      )}
      {video?.provider === 'youtube' && !hasExplicitNavigatorBlock && (
        <EpisodeNavigatorBlockComponent
          orderingMode={isMlbTenant ? 'episode_number' : 'published_date'}
          scopeToCategory={true}
          showThumbnails={true}
          docContext={postDocContext}
        />
      )}
      <RenderBlocks blocks={layout} docContext={postDocContext} />
      {related.length > 0 && (
        <div className="container mt-16">
          <h2 className="mb-6 text-2xl font-bold">Related Posts</h2>
          <CollectionArchive posts={related} showCategories columns={3} />
        </div>
      )}
      <ClearwaterToday exclude={slug} related={String(post.title||'')}/>
    </article>
  )
}

export async function generateMetadata({ params }: Args): Promise<Metadata> {
  const { slug } = await params
  const post = await queryPostBySlug({ slug })
  return generateMeta({ doc: post, section: 'posts' })
}

/**
 * Load related posts with depth 2 so their meta.image / hero.media populate
 * (the parent query is depth 1, which leaves those nested relations as IDs →
 * "No image" cards). Scoped to the related IDs and preserves author order.
 */
async function loadRelatedPosts(relatedPosts: Post['relatedPosts']): Promise<Post[]> {
  const ids = (relatedPosts ?? [])
    .map((p) => (typeof p === 'object' && p != null ? p.id : p))
    .filter((v): v is number => typeof v === 'number')
  if (ids.length === 0) return []
  try {
    const payload = await getPayload({ config: configPromise })
    const result = await payload.find({
      collection: 'posts',
      where: { id: { in: ids } },
      depth: 2,
      limit: ids.length,
      overrideAccess: true,
      pagination: false,
    })
    const byId = new Map(result.docs.map((d) => [d.id, d]))
    return ids.map((id) => byId.get(id)).filter((d): d is Post => Boolean(d))
  } catch {
    return []
  }
}

async function queryPostBySlug({ slug }: { slug: string }) {
  try {
    const { isEnabled: draft } = await draftMode()
    const { tenantFilter } = await resolveTenantFromHeaders()
    const payload = await getPayload({ config: configPromise })

    const result = await payload.find({
      collection: 'posts',
      draft,
      depth: 1,
      limit: 1,
      overrideAccess: true, // Public posts must be readable without auth
      pagination: false,
      where: {
        and: [
          { slug: { equals: slug } },
          ...(draft ? [] : [{ _status: { equals: 'published' } }]),
          tenantFilter,
        ],
      },
    })

    return result.docs?.[0] ?? null
  } catch (err) {
    console.error('[queryPostBySlug] Query failed:', err)
    return null
  }
}
