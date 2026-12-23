'use client'

import Link from 'next/link'
import React, { Fragment } from 'react'

import type { Post } from '@/payload-types'
import { Media } from '@/components/Media'
import { computeEmbedUrl } from '@/utilities/computeEmbedUrl'
import { cn } from '@/utilities/cn'
import {
  classifyVideoLength,
  formatDurationLabel,
  normalizePostVideoMeta,
} from '@/utilities/videoMeta'

export type PostCardData = Pick<
  Post,
  'slug' | 'title' | 'categories' | 'meta' | 'publishedOn' | 'sourceUrl' | 'sourceType'
> & {
  id?: number | string
  access?: string | null
  durationSeconds?: number | null
  // Payload JSON may be scalar. normalizePostVideoMeta validates it before rendering.
  videoMeta?: unknown
  hero?: { media?: number | Post['hero']['media'] }
}

export const PostCard: React.FC<{
  className?: string
  post: PostCardData
  showCategories?: boolean
  /** Where the card links. The Archive block renders products through this same
   *  card, and every one of them linked to /posts/<slug> — a 404. */
  basePath?: string
  locked?: boolean
  isUnlockedMember?: boolean
  onLockedClick?: (post: PostCardData, thumbnailUrl: string | null) => void
  /** Optional owner-only 1-click Hide (unpublishes & blocks future harvester re-sync). */
  onHide?: (post: PostCardData) => void
  hiding?: boolean
}> = ({
  className,
  post,
  showCategories = true,
  basePath = '/posts',
  locked = false,
  isUnlockedMember = false,
  onLockedClick,
  onHide,
  hiding = false,
}) => {
  const {
    slug,
    title,
    categories,
    meta,
    publishedOn,
    hero,
    sourceUrl,
    sourceType,
    access,
    durationSeconds,
    videoMeta,
  } = post
  const normalizedVideoMeta = normalizePostVideoMeta(videoMeta, durationSeconds)
  const durationLabel =
    normalizedVideoMeta?.durationLabel || formatDurationLabel(durationSeconds)
  const lengthBucket =
    normalizedVideoMeta?.lengthBucket || classifyVideoLength(durationSeconds)
  const indexedClipCount = normalizedVideoMeta?.clips?.length ?? 0
  const featuredStartSec = normalizedVideoMeta?.featuredStartSec ?? 0
  const cardHref =
    basePath === '/posts' && featuredStartSec > 0
      ? `${basePath}/${slug}?t=${featuredStartSec}`
      : `${basePath}/${slug}`
  const metaImage = typeof meta?.image === 'object' ? meta.image : null
  const heroMedia = typeof hero?.media === 'object' ? hero.media : null
  const thumbnail = metaImage || heroMedia

  const ytEmbed =
    !thumbnail && sourceUrl && (sourceType === 'youtube' || sourceUrl.includes('youtu'))
      ? computeEmbedUrl(sourceUrl)
      : null
  const ytFallbackThumb =
    ytEmbed?.provider === 'youtube' && ytEmbed.videoId
      ? `https://i.ytimg.com/vi/${ytEmbed.videoId}/hqdefault.jpg`
      : null

  const resolvedThumbUrl =
    thumbnail && typeof thumbnail === 'object' && 'url' in thumbnail
      ? ((thumbnail as { url?: string | null }).url ?? ytFallbackThumb)
      : ytFallbackThumb

  const handleLinkClick =
    locked && onLockedClick
      ? (e: React.MouseEvent<HTMLAnchorElement>) => {
          e.preventDefault()
          onLockedClick(post, resolvedThumbUrl)
        }
      : undefined

  const description = typeof meta?.description === 'string' ? meta.description : undefined
  const hasCategories = categories && Array.isArray(categories) && categories.length > 0

  return (
    <article
      className={cn(
        'border border-border rounded-lg overflow-hidden bg-card hover:border-primary/40 hover:shadow-lg hover:shadow-primary/5 transition-all duration-200',
        className,
      )}
    >
      <Link href={cardHref} onClick={handleLinkClick} className="block">
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-muted">
          {thumbnail && typeof thumbnail === 'object' ? (
            <Media fill imgClassName="object-cover" resource={thumbnail} size="33vw" />
          ) : ytFallbackThumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={ytFallbackThumb}
              alt={title || 'Video thumbnail'}
              className="h-full w-full object-cover"
              loading="lazy"
            />
          ) : (
            <div className="flex h-full w-full flex-col justify-between bg-gradient-to-br from-slate-950 via-slate-900 to-sky-950 p-4 text-slate-100">
              <span className="inline-flex w-fit items-center rounded-full border border-sky-400/30 bg-sky-500/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-300">
                {normalizedVideoMeta?.isDailyPrecis
                  ? 'Daily Précis'
                  : hasCategories && typeof (categories as { title?: string }[])[0] === 'object'
                    ? ((categories as { title?: string }[])[0]?.title || 'Editorial')
                    : 'Editorial'}
              </span>
              <span className="line-clamp-3 text-sm font-bold leading-snug text-white/95">
                {title}
              </span>
            </div>
          )}
          {access && access !== 'public' && (
            isUnlockedMember && !locked ? (
              <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-emerald-400/50 bg-emerald-950/85 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 shadow-sm backdrop-blur-sm">
                🔓 Member
              </span>
            ) : (
              <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-slate-950/85 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300 shadow-sm backdrop-blur-sm">
                {access === 'authenticated' ? '🔒 Sign In' : '🔒 Members Only'}
              </span>
            )
          )}
          {/* Bottom-left indexed clips or Road Trip pill */}
          {(lengthBucket === 'road-trip' || indexedClipCount > 0) && (
            <div className="absolute bottom-2 left-2 flex flex-wrap items-center gap-1.5">
              {lengthBucket === 'road-trip' && (
                <span className="inline-flex items-center rounded bg-amber-500/90 px-1.5 py-0.5 text-[11px] font-bold tracking-tight text-slate-950 shadow-sm">
                  Road Trip · 3h+
                </span>
              )}
              {indexedClipCount > 0 && (
                <span className="inline-flex items-center rounded bg-slate-950/85 px-1.5 py-0.5 text-[11px] font-medium text-sky-300 border border-sky-400/40 backdrop-blur-sm">
                  {indexedClipCount} {indexedClipCount === 1 ? 'Clip' : 'Clips'}
                </span>
              )}
            </div>
          )}
          {/* Classic YouTube bottom-right duration pill */}
          {durationLabel && (
            <span className="absolute bottom-2 right-2 rounded bg-black/85 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white shadow-sm">
              {durationLabel}
            </span>
          )}
        </div>
      </Link>
      <div className="p-4">
        {showCategories && hasCategories && (
          <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {(categories as { name?: string; title?: string }[]).map((cat, i) => (
              <Fragment key={i}>
                {typeof cat === 'object' && (cat?.title ?? cat?.name) ? (cat.title ?? cat.name) : 'Uncategorized'}
                {i < (categories?.length ?? 0) - 1 && ', '}
              </Fragment>
            ))}
          </div>
        )}
        <h3 className="text-lg font-semibold">
          <Link href={cardHref} onClick={handleLinkClick} className="hover:underline">
            {title}
          </Link>
        </h3>
        <div className="mt-1 flex items-center justify-between gap-2">
          {publishedOn ? (
            <time
              dateTime={new Date(publishedOn).toISOString()}
              className="block text-sm text-muted-foreground"
            >
              {new Date(publishedOn).toLocaleDateString()}
            </time>
          ) : (
            <span />
          )}
          {onHide && post.id != null && (
            <button
              type="button"
              disabled={hiding}
              onClick={(e) => {
                e.preventDefault()
                e.stopPropagation()
                onHide(post)
              }}
              title="Hide from feed and prevent future auto-sync"
              className="rounded border border-border/70 px-2 py-0.5 text-[11px] font-medium text-muted-foreground opacity-70 transition-opacity hover:border-destructive/50 hover:text-destructive hover:opacity-100 disabled:opacity-40"
            >
              {hiding ? 'Hiding…' : 'Hide'}
            </button>
          )}
        </div>
        {description && (
          <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{description}</p>
        )}
      </div>
    </article>
  )
}
