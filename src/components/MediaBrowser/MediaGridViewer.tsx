'use client'

import React, { useCallback, useMemo, useState } from 'react'
import Link from 'next/link'
import { FileText, Film, Hash, Loader2, MessageSquare, Eye, Pencil } from 'lucide-react'
import { ImageLightbox, type LightboxImage } from '@/components/ChatControl/ImageLightbox'
import { useInfiniteScroll } from './useInfiniteScroll'

export interface MediaBrowserItem {
  key: string
  url: string
  thumbnailUrl?: string | null
  filename: string
  caption?: string
  mimeType: string
  filesize?: number
  dimensions?: string
  authorName?: string
  channelLabel?: string
  isImage: boolean
  isVideo?: boolean
  editHref?: string
  onJumpToContext?: () => void
  contextTooltip?: string
}

export function formatMediaBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return ''
  const units = ['B', 'KB', 'MB', 'GB']
  let n = bytes
  let i = 0
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024
    i++
  }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${units[i]}`
}

export function matchesMediaFilter(
  item: Pick<MediaBrowserItem, 'filename' | 'caption' | 'authorName' | 'mimeType' | 'isImage' | 'isVideo'>,
  query: string,
  typeFilter: 'all' | 'image' | 'video' | 'document',
): boolean {
  const isImg = item.isImage || item.mimeType.startsWith('image/')
  const isVid = Boolean(item.isVideo) || item.mimeType.startsWith('video/')
  if (typeFilter === 'image' && !isImg) return false
  if (typeFilter === 'video' && !isVid) return false
  if (typeFilter === 'document' && (isImg || isVid)) return false

  const q = query.trim().toLowerCase()
  if (!q) return true
  return (
    item.filename.toLowerCase().includes(q) ||
    (item.caption || '').toLowerCase().includes(q) ||
    (item.authorName || '').toLowerCase().includes(q) ||
    item.mimeType.toLowerCase().includes(q)
  )
}

interface MediaGridViewerProps {
  items: MediaBrowserItem[]
  totalCount?: number
  hasMore: boolean
  loadingMore: boolean
  onLoadMore: () => void
  /** Compact 4-col grid for Spaces applet vs denser 5-col grid for Media Library. */
  density?: 'compact' | 'library'
  emptyState?: React.ReactNode
}

/**
 * Common infinite-scroll media/files grid + shared Prev/Next Lightbox viewer.
 * Used by both /dashboard/media and the Spaces FilesBrowser applet.
 */
export function MediaGridViewer({
  items,
  totalCount,
  hasMore,
  loadingMore,
  onLoadMore,
  density = 'compact',
  emptyState,
}: MediaGridViewerProps) {
  const [viewerOpen, setViewerOpen] = useState(false)
  const [viewerIndex, setViewerIndex] = useState(0)

  const sentinelRef = useInfiniteScroll({
    hasMore,
    loading: loadingMore,
    onLoadMore,
  })

  const lightboxItems: LightboxImage[] = useMemo(
    () =>
      items.map((item) => ({
        url: item.url,
        alt: item.caption || item.filename,
        filename: item.filename,
        mimeType: item.mimeType,
        isImage: item.isImage,
        filesizeLabel: formatMediaBytes(item.filesize) || undefined,
        dimensions: item.dimensions,
        authorName: item.authorName,
        channelLabel: item.channelLabel,
        editHref: item.editHref,
        onJumpToContext: item.onJumpToContext,
      })),
    [items],
  )

  const openAt = useCallback((idx: number) => {
    setViewerIndex(idx)
    setViewerOpen(true)
  }, [])

  if (items.length === 0) {
    return (
      <>
        {emptyState || (
          <div className="rounded-lg border border-dashed border-border bg-muted/10 p-10 text-center text-xs text-muted-foreground">
            No files match your filters.
          </div>
        )}
      </>
    )
  }

  const gridClass =
    density === 'library'
      ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
      : 'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4'

  const aspectClass = density === 'library' ? 'aspect-square' : 'aspect-video'

  return (
    <>
      <div className={gridClass}>
        {items.map((item, idx) => {
          const isVid = Boolean(item.isVideo) || item.mimeType.startsWith('video/')
          const metaLine = [
            item.dimensions,
            formatMediaBytes(item.filesize),
            item.authorName,
          ]
            .filter(Boolean)
            .join(' · ')

          return (
            <div
              key={item.key}
              className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card transition-colors hover:border-primary/40"
            >
              <button
                type="button"
                onClick={() => openAt(idx)}
                className={`relative flex ${aspectClass} w-full items-center justify-center overflow-hidden bg-muted/40 cursor-pointer`}
                title={`View ${item.filename}`}
              >
                {item.isImage && (item.thumbnailUrl || item.url) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.thumbnailUrl || item.url}
                    alt={item.caption || item.filename}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                  />
                ) : isVid ? (
                  <div className="flex flex-col items-center gap-1 text-muted-foreground">
                    <Film size={28} />
                    <span className="text-[10px] uppercase">video</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-1 text-muted-foreground">
                    <FileText size={28} />
                    <span className="text-[10px] uppercase">
                      {item.filename.split('.').pop()?.slice(0, 5) || 'file'}
                    </span>
                  </div>
                )}
              </button>

              <div className="flex flex-1 flex-col gap-1 p-2.5">
                <button
                  type="button"
                  onClick={() => openAt(idx)}
                  className="truncate text-left text-xs font-medium hover:text-primary"
                  title={item.filename}
                >
                  {item.caption || item.filename}
                </button>
                {metaLine && (
                  <p className="truncate text-[10px] text-muted-foreground">{metaLine}</p>
                )}

                {item.channelLabel && (
                  <span className="inline-flex w-fit items-center gap-0.5 rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground">
                    <Hash size={9} />
                    {item.channelLabel}
                  </span>
                )}

                <div className="mt-auto flex items-center justify-between pt-1">
                  {item.onJumpToContext ? (
                    <button
                      type="button"
                      onClick={item.onJumpToContext}
                      className="flex items-center gap-1 text-[10px] font-medium text-primary hover:underline"
                      title={item.contextTooltip || 'View in chat'}
                    >
                      <MessageSquare size={11} />
                      In context
                    </button>
                  ) : item.editHref ? (
                    <Link
                      href={item.editHref}
                      className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                    >
                      <Pencil size={10} />
                      Edit
                    </Link>
                  ) : (
                    <span />
                  )}

                  <button
                    type="button"
                    onClick={() => openAt(idx)}
                    className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                    title={`View ${item.filename} in lightbox`}
                  >
                    <Eye size={11} />
                    View
                  </button>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* Infinite Scroll Sentinel + Manual Fallback */}
      <div ref={sentinelRef} className="mt-6 flex items-center justify-center py-2">
        {loadingMore ? (
          <div className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading more…
          </div>
        ) : hasMore ? (
          <button
            type="button"
            onClick={onLoadMore}
            className="rounded-md border border-border bg-background px-4 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
          >
            Load more
          </button>
        ) : (
          <span className="text-[11px] text-muted-foreground/70">
            Showing all {items.length} item{items.length !== 1 ? 's' : ''}
          </span>
        )}
      </div>

      <ImageLightbox
        images={lightboxItems}
        initialIndex={viewerIndex}
        open={viewerOpen}
        onOpenChange={setViewerOpen}
        totalCount={totalCount}
        hasMore={hasMore}
        loadingMore={loadingMore}
        onLoadMore={onLoadMore}
      />
    </>
  )
}
