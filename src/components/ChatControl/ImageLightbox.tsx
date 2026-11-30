'use client'

import React, { useCallback, useEffect, useState } from 'react'
import {
  XIcon,
  DownloadIcon,
  ChevronLeft,
  ChevronRight,
  ExternalLinkIcon,
  FileTextIcon,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog'

export interface LightboxImage {
  url: string
  alt?: string
  mediaId?: number
  /** Optional MIME type (e.g. 'application/pdf', 'video/mp4', 'audio/mpeg') for non-image files. */
  mimeType?: string
  /** Optional display filename shown in the viewer header / fallback card. */
  filename?: string
  /** Defaults to true when omitted so existing image-only callers stay unchanged. */
  isImage?: boolean
}

interface ImageLightboxProps {
  images: LightboxImage[]
  initialIndex?: number
  open: boolean
  onOpenChange: (open: boolean) => void
}

function classifyItem(item: LightboxImage): 'image' | 'pdf' | 'video' | 'audio' | 'file' {
  const mime = (item.mimeType || '').toLowerCase()
  const lowerUrl = (item.filename || item.url || '').toLowerCase()
  if (item.isImage === true) return 'image'
  if (mime.startsWith('image/')) return 'image'
  if (mime === 'application/pdf' || lowerUrl.endsWith('.pdf')) return 'pdf'
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)(\?|$)/.test(lowerUrl)) return 'video'
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)(\?|$)/.test(lowerUrl)) return 'audio'
  // Backward-compatible default when caller didn't pass `isImage` or `mimeType`
  if (item.isImage === undefined && !mime) return 'image'
  return 'file'
}

/**
 * Full-screen media & file lightbox.
 *
 * Intentionally NOT built on Embla/Carousel. A carousel translates a flex track
 * by measured slide widths; with `align: center` any measurement taken while the
 * Radix dialog is mid-zoom (or before images load) is off by a few px and the
 * error ACCUMULATES per slide — that's the "centers on two with 2 images, three
 * with 3" drift. A lightbox only ever shows ONE item, so we just render the
 * current index. No track, no measurement, no drift — always dead-centered.
 */
export function ImageLightbox({
  images,
  initialIndex = 0,
  open,
  onOpenChange,
}: ImageLightboxProps) {
  const [current, setCurrent] = useState(initialIndex)

  // Snap to the clicked item whenever the lightbox (re)opens or the source
  // index changes.
  useEffect(() => {
    if (open) {
      const clamped = Math.max(0, Math.min(initialIndex, Math.max(0, images.length - 1)))
      setCurrent(clamped)
    }
  }, [open, initialIndex, images.length])

  const count = images.length
  const showNav = count > 1

  const goPrev = useCallback(() => {
    setCurrent((c) => (c - 1 + count) % count)
  }, [count])

  const goNext = useCallback(() => {
    setCurrent((c) => (c + 1) % count)
  }, [count])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        goPrev()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        goNext()
      }
    },
    [goPrev, goNext],
  )

  const handleDownload = useCallback(() => {
    const item = images[current]
    if (!item) return
    const a = document.createElement('a')
    a.href = item.url
    a.download = item.filename || item.alt || `file-${current + 1}`
    a.target = '_blank'
    a.click()
  }, [images, current])

  if (count === 0) return null

  const active = images[current] || images[0]
  const kind = classifyItem(active)
  const displayTitle = active.alt || active.filename || `Item ${current + 1}`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        // The shared DialogContent is a `grid` with `gap-4` + `p-6` and a
        // top/left-50% + translate centering. Those defaults shrink/offset the
        // image cell (the "almost centered but consistently off" drift). Force a
        // plain full-viewport block with no gap/padding so the absolutely-
        // positioned media layer below fills the box and centers true.
        className="!grid-cols-1 !grid-rows-1 gap-0 max-w-[95vw] max-h-[95vh] w-full h-full border-0 bg-black/95 p-0 sm:max-w-[95vw] overflow-hidden"
        onKeyDown={handleKeyDown}
      >
        {/* Accessible title (visually hidden) */}
        <DialogTitle className="sr-only">
          {displayTitle} ({current + 1} of {count})
        </DialogTitle>

        {/* Top bar — counter + filename + actions */}
        <div className="absolute top-0 left-0 right-0 z-10 flex items-center justify-between gap-3 px-4 py-3 bg-gradient-to-b from-black/75 to-transparent">
          <div className="flex min-w-0 items-center gap-3">
            {showNav && (
              <span className="shrink-0 text-white/80 text-sm font-medium">
                {current + 1} / {count}
              </span>
            )}
            <span className="truncate text-white/90 text-sm font-medium" title={displayTitle}>
              {displayTitle}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <a
              href={active.url}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full p-2 text-white/70 hover:text-white hover:bg-white/10 transition-colors"
              title="Open in new tab"
            >
              <ExternalLinkIcon className="size-4" />
            </a>
            <button
              type="button"
              onClick={handleDownload}
              className="rounded-full p-2 text-white/70 hover:text-white hover:bg-white/10 transition-colors"
              title="Download"
            >
              <DownloadIcon className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="rounded-full p-2 text-white/70 hover:text-white hover:bg-white/10 transition-colors"
              title="Close (Esc)"
            >
              <XIcon className="size-5" />
            </button>
          </div>
        </div>

        {/* Single centered item — absolute inset-0 fills the dialog box
            regardless of the inherited grid flow, so the flex centering is
            measured against the full viewport (true center). */}
        <div className="absolute inset-0 flex items-center justify-center px-16 py-16">
          {kind === 'image' ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={active.url}
              src={active.url}
              alt={displayTitle}
              className="max-w-[90vw] max-h-[80vh] w-auto h-auto object-contain rounded-lg select-none"
              draggable={false}
            />
          ) : kind === 'pdf' ? (
            <iframe
              key={active.url}
              src={active.url}
              title={displayTitle}
              className="w-[82vw] h-[76vh] rounded-lg border border-white/15 bg-white"
            />
          ) : kind === 'video' ? (
            <video
              key={active.url}
              src={active.url}
              controls
              className="max-w-[85vw] max-h-[78vh] rounded-lg bg-black"
            />
          ) : kind === 'audio' ? (
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-white/15 bg-zinc-900/90 px-8 py-8 text-center">
              <FileTextIcon className="size-12 text-white/70" />
              <p className="max-w-md truncate text-sm font-medium text-white">{displayTitle}</p>
              <audio key={active.url} src={active.url} controls className="w-80 max-w-full" />
            </div>
          ) : (
            <div className="flex flex-col items-center gap-4 rounded-2xl border border-white/15 bg-zinc-900/90 px-10 py-8 text-center">
              <FileTextIcon className="size-14 text-white/60" />
              <div>
                <p className="max-w-md break-all text-base font-semibold text-white">{displayTitle}</p>
                {active.mimeType && (
                  <p className="mt-1 font-mono text-xs text-white/50">{active.mimeType}</p>
                )}
              </div>
              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 rounded-md bg-white px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-white/90"
                >
                  <DownloadIcon className="size-4" />
                  Download
                </button>
                <a
                  href={active.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md border border-white/25 px-4 py-2 text-xs font-medium text-white hover:bg-white/10"
                >
                  <ExternalLinkIcon className="size-4" />
                  Open in New Tab
                </a>
              </div>
            </div>
          )}
        </div>

        {/* Navigation arrows (only for multiple items) */}
        {showNav && (
          <>
            <button
              type="button"
              onClick={goPrev}
              className="absolute left-4 top-1/2 -translate-y-1/2 z-10 rounded-full bg-black/50 p-3 text-white/85 hover:bg-black/75 hover:text-white transition-colors backdrop-blur-sm"
              aria-label="Previous item"
            >
              <ChevronLeft className="size-6" />
            </button>
            <button
              type="button"
              onClick={goNext}
              className="absolute right-4 top-1/2 -translate-y-1/2 z-10 rounded-full bg-black/50 p-3 text-white/85 hover:bg-black/75 hover:text-white transition-colors backdrop-blur-sm"
              aria-label="Next item"
            >
              <ChevronRight className="size-6" />
            </button>
          </>
        )}

        {/* Thumbnail strip (3+ items) */}
        {count > 2 && (
          <div className="absolute bottom-0 left-0 right-0 z-10 flex items-center justify-center gap-2 overflow-x-auto px-4 py-3 bg-gradient-to-t from-black/75 to-transparent">
            {images.map((item, i) => {
              const itemKind = classifyItem(item)
              return (
                <button
                  type="button"
                  key={`thumb-${i}`}
                  onClick={() => setCurrent(i)}
                  className={`shrink-0 rounded-md overflow-hidden border-2 transition-all ${
                    i === current
                      ? 'border-white/90 opacity-100 scale-110'
                      : 'border-transparent opacity-50 hover:opacity-80'
                  }`}
                  title={item.alt || item.filename || `Item ${i + 1}`}
                >
                  {itemKind === 'image' ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.url}
                      alt={item.alt || `Thumbnail ${i + 1}`}
                      className="size-12 object-cover"
                    />
                  ) : (
                    <div className="flex size-12 flex-col items-center justify-center bg-zinc-800 text-white/80">
                      <FileTextIcon className="size-5" />
                      <span className="text-[8px] uppercase">
                        {(item.filename || item.url).split('.').pop()?.slice(0, 4) || 'file'}
                      </span>
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
