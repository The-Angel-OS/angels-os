'use client'

import React, { useCallback, useEffect, useState } from 'react'
import {
  XIcon,
  DownloadIcon,
  ChevronLeft,
  ChevronRight,
  ExternalLinkIcon,
  FileTextIcon,
  InfoIcon,
  PencilIcon,
  CopyIcon,
  CheckIcon,
  MessageSquareIcon,
  RotateCcwIcon,
  RotateCwIcon,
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
  /** Optional display filename shown in the viewer header / info pane. */
  filename?: string
  /** Defaults to true when omitted so existing image-only callers stay unchanged. */
  isImage?: boolean
  /** Optional formatted file size (e.g. '3.4 MB'). */
  filesizeLabel?: string
  /** Optional pixel dimensions (e.g. '1920×1080'). */
  dimensions?: string
  /** Optional uploader / message author name. */
  authorName?: string
  /** Optional channel label when viewed from Spaces Files. */
  channelLabel?: string
  /** Optional Payload Admin edit link (e.g. '/admin/collections/media/123'). */
  editHref?: string
  /** Optional jump-to-message callback when viewed from Spaces Files. */
  onJumpToContext?: () => void
}

interface ImageLightboxProps {
  images: LightboxImage[]
  initialIndex?: number
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Optional total count (e.g. across paginated library) for counter display. */
  totalCount?: number
  /** Optional infinite-scroll callback triggered automatically as user nears the end. */
  hasMore?: boolean
  loadingMore?: boolean
  onLoadMore?: () => void
}

function classifyItem(item: LightboxImage): 'image' | 'pdf' | 'video' | 'audio' | 'file' {
  const mime = (item.mimeType || '').toLowerCase()
  const lowerUrl = (item.filename || item.url || '').toLowerCase()
  if (item.isImage === true) return 'image'
  if (mime.startsWith('image/')) return 'image'
  if (mime === 'application/pdf' || lowerUrl.endsWith('.pdf')) return 'pdf'
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|m4v)(\?|$)/.test(lowerUrl)) return 'video'
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|flac)(\?|$)/.test(lowerUrl)) return 'audio'
  if (item.isImage === undefined && !mime) return 'image'
  return 'file'
}

/**
 * Full-screen Google Photos–style media & file lightbox.
 *
 * Features:
 * - Dead-centered single-item stage (no Embla track drift)
 * - Prev/Next arrows + keyboard ← / → + `i` to toggle the Info & Actions pane
 * - Auto-triggers `onLoadMore` when stepping within 4 items of the end so you can
 *   lightbox seamlessly through an entire infinite-scroll Media Library
 * - Collapsible right-hand Google Photos–style Info & Actions drawer (Copy URL,
 *   Edit in Admin, Jump to Chat Context, Download, Open in New Tab, metadata)
 */
export function ImageLightbox({
  images,
  initialIndex = 0,
  open,
  onOpenChange,
  totalCount,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}: ImageLightboxProps) {
  const [current, setCurrent] = useState(initialIndex)
  const [infoOpen, setInfoOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [rotating, setRotating] = useState(false)
  const [rotateStatus, setRotateStatus] = useState<string | null>(null)
  const [cacheBustByUrl, setCacheBustByUrl] = useState<Record<string, number>>({})

  useEffect(() => {
    if (open) {
      const clamped = Math.max(0, Math.min(initialIndex, Math.max(0, images.length - 1)))
      setCurrent(clamped)
    }
  }, [open, initialIndex, images.length])

  // Auto-prefetch next page when stepping near the end of loaded items
  useEffect(() => {
    if (!open || !hasMore || loadingMore || !onLoadMore) return
    if (images.length > 0 && current >= images.length - 4) {
      onLoadMore()
    }
  }, [open, current, images.length, hasMore, loadingMore, onLoadMore])

  const count = images.length
  const showNav = count > 1

  const goPrev = useCallback(() => {
    setCurrent((c) => (c - 1 + count) % count)
  }, [count])

  const goNext = useCallback(() => {
    setCurrent((c) => {
      // If more pages are still loading at the tail, advance up to the last loaded item
      if (hasMore && c === count - 1) return c
      return (c + 1) % count
    })
  }, [count, hasMore])

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        goPrev()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        goNext()
      } else if (e.key === 'i' || e.key === 'I') {
        e.preventDefault()
        setInfoOpen((v) => !v)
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

  const handleCopyUrl = useCallback(() => {
    const item = images[current]
    if (!item) return
    const fullUrl = item.url.startsWith('http')
      ? item.url
      : `${window.location.origin}${item.url.startsWith('/') ? '' : '/'}${item.url}`
    void navigator.clipboard?.writeText(fullUrl).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    })
  }, [images, current])

  if (count === 0) return null

  const active = images[current] || images[0]
  const kind = classifyItem(active)
  const bustTs = cacheBustByUrl[active.url]
  const effectiveUrl = bustTs
    ? `${active.url}${active.url.includes('?') ? '&' : '?'}v=${bustTs}`
    : active.url

  const handleRotate = async (degrees: 90 | -90) => {
    if (!active.mediaId || rotating) return
    setRotating(true)
    setRotateStatus(null)
    try {
      const res = await fetch('/api/media-ops/rotate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mediaId: active.mediaId, degrees }),
      })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setRotateStatus(data.error || `Rotate failed (${res.status})`)
        return
      }
      setCacheBustByUrl((prev) => ({ ...prev, [active.url]: Date.now() }))
      setRotateStatus(`Rotated ${degrees > 0 ? '+90°' : '-90°'} in R2 ✓`)
      setTimeout(() => setRotateStatus(null), 2500)
    } catch {
      setRotateStatus('Network error rotating image')
    } finally {
      setRotating(false)
    }
  }
  const displayTitle = active.alt || active.filename || `Item ${current + 1}`
  const denominator = totalCount && totalCount > count ? totalCount : count

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="!flex !flex-row gap-0 max-w-[96vw] max-h-[95vh] w-full h-full border-0 bg-black/95 p-0 sm:max-w-[96vw] overflow-hidden"
        onKeyDown={handleKeyDown}
      >
        <DialogTitle className="sr-only">
          {displayTitle} ({current + 1} of {denominator})
        </DialogTitle>

        {/* Main Viewport Stage */}
        <div className="relative flex-1 min-w-0 h-full">
          {/* Top bar — Google Photos style action bar */}
          <div className="absolute top-0 left-0 right-0 z-10 flex items-center justify-between gap-3 px-4 py-3 bg-gradient-to-b from-black/80 to-transparent">
            <div className="flex min-w-0 items-center gap-3">
              {showNav && (
                <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-white/90 text-xs font-medium">
                  {current + 1} / {denominator}
                  {loadingMore ? '…' : ''}
                </span>
              )}
              <span className="truncate text-white/90 text-sm font-medium" title={displayTitle}>
                {displayTitle}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {kind === 'image' && active.mediaId && (
                <>
                  <button
                    type="button"
                    disabled={rotating}
                    onClick={() => void handleRotate(-90)}
                    className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/20 transition-colors disabled:opacity-50"
                    title="Rotate 90° counter-clockwise (saves permanently to R2)"
                  >
                    <RotateCcwIcon className="size-3.5" />
                    <span className="hidden md:inline">-90°</span>
                  </button>
                  <button
                    type="button"
                    disabled={rotating}
                    onClick={() => void handleRotate(90)}
                    className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/20 transition-colors disabled:opacity-50"
                    title="Rotate 90° clockwise (saves permanently to R2)"
                  >
                    <RotateCwIcon className="size-3.5" />
                    <span className="hidden md:inline">+90°</span>
                  </button>
                </>
              )}
              {rotateStatus && (
                <span className="hidden sm:inline-flex items-center rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  {rotateStatus}
                </span>
              )}
              {active.editHref && (
                <a
                  href={active.editHref}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20 transition-colors"
                  title="Edit metadata in Payload Admin"
                >
                  <PencilIcon className="size-3.5" />
                  <span className="hidden sm:inline">Edit</span>
                </a>
              )}
              {active.onJumpToContext && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenChange(false)
                    active.onJumpToContext?.()
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20 transition-colors"
                  title="Jump to source message in chat"
                >
                  <MessageSquareIcon className="size-3.5" />
                  <span className="hidden sm:inline">In context</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleCopyUrl}
                className="rounded-full p-2 text-white/75 hover:text-white hover:bg-white/10 transition-colors"
                title="Copy direct URL"
              >
                {copied ? <CheckIcon className="size-4 text-emerald-400" /> : <CopyIcon className="size-4" />}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="rounded-full p-2 text-white/75 hover:text-white hover:bg-white/10 transition-colors"
                title="Download"
              >
                <DownloadIcon className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => setInfoOpen((v) => !v)}
                className={`rounded-full p-2 transition-colors ${
                  infoOpen
                    ? 'bg-white/20 text-white'
                    : 'text-white/75 hover:text-white hover:bg-white/10'
                }`}
                title="Info & Options (i)"
                aria-pressed={infoOpen}
              >
                <InfoIcon className="size-4" />
              </button>
              <a
                href={active.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-full p-2 text-white/75 hover:text-white hover:bg-white/10 transition-colors"
                title="Open in new tab"
              >
                <ExternalLinkIcon className="size-4" />
              </a>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="rounded-full p-2 text-white/75 hover:text-white hover:bg-white/10 transition-colors"
                title="Close (Esc)"
              >
                <XIcon className="size-5" />
              </button>
            </div>
          </div>

          {/* Centered Media Canvas */}
          <div className="absolute inset-0 flex items-center justify-center px-16 py-16">
            {kind === 'image' ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={effectiveUrl}
                src={effectiveUrl}
                alt={displayTitle}
                className="max-w-full max-h-full w-auto h-auto object-contain rounded-lg select-none"
                draggable={false}
              />
            ) : kind === 'pdf' ? (
              <iframe
                key={active.url}
                src={active.url}
                title={displayTitle}
                className="w-full h-full max-w-[82vw] max-h-[76vh] rounded-lg border border-white/15 bg-white"
              />
            ) : kind === 'video' ? (
              <video
                key={active.url}
                src={active.url}
                controls
                className="max-w-full max-h-full rounded-lg bg-black"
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

          {/* Prev / Next Arrows */}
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

          {/* Bottom Thumbnail Strip (3+ items) */}
          {count > 2 && (
            <div className="absolute bottom-0 left-0 right-0 z-10 flex items-center justify-center gap-2 overflow-x-auto px-4 py-3 bg-gradient-to-t from-black/80 to-transparent">
              {images.slice(Math.max(0, current - 12), Math.min(count, current + 13)).map((item, offset) => {
                const i = Math.max(0, current - 12) + offset
                const itemKind = classifyItem(item)
                return (
                  <button
                    type="button"
                    key={`thumb-${i}`}
                    onClick={() => setCurrent(i)}
                    className={`shrink-0 rounded-md overflow-hidden border-2 transition-all ${
                      i === current
                        ? 'border-white/95 opacity-100 scale-110'
                        : 'border-transparent opacity-50 hover:opacity-85'
                    }`}
                    title={item.alt || item.filename || `Item ${i + 1}`}
                  >
                    {itemKind === 'image' ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.url}
                        alt={item.alt || `Thumbnail ${i + 1}`}
                        className="size-11 object-cover"
                      />
                    ) : (
                      <div className="flex size-11 flex-col items-center justify-center bg-zinc-800 text-white/80">
                        <FileTextIcon className="size-4" />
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
        </div>

        {/* Google Photos–style Collapsible Info & Actions Drawer */}
        {infoOpen && (
          <aside className="w-80 shrink-0 border-l border-white/10 bg-zinc-950 text-white flex flex-col overflow-y-auto">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <span className="text-sm font-semibold">Info &amp; Options</span>
              <button
                type="button"
                onClick={() => setInfoOpen(false)}
                className="rounded-full p-1 text-white/60 hover:bg-white/10 hover:text-white"
                aria-label="Close info panel"
              >
                <XIcon className="size-4" />
              </button>
            </div>

            <div className="p-4 space-y-5 text-xs">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-white/45 mb-1">Filename</div>
                <p className="break-all font-medium text-white/95">
                  {active.filename || displayTitle}
                </p>
                {active.alt && active.alt !== active.filename && (
                  <p className="mt-1 text-white/70">{active.alt}</p>
                )}
              </div>

              <div className="space-y-2 border-t border-white/10 pt-4">
                <div className="text-[10px] uppercase tracking-wider text-white/45">Details</div>
                {active.dimensions && (
                  <div className="flex justify-between gap-2">
                    <span className="text-white/55">Dimensions</span>
                    <span className="font-mono text-white/90">{active.dimensions}</span>
                  </div>
                )}
                {active.filesizeLabel && (
                  <div className="flex justify-between gap-2">
                    <span className="text-white/55">File size</span>
                    <span className="font-mono text-white/90">{active.filesizeLabel}</span>
                  </div>
                )}
                {active.mimeType && (
                  <div className="flex justify-between gap-2">
                    <span className="text-white/55">Type</span>
                    <span className="font-mono text-white/90">{active.mimeType}</span>
                  </div>
                )}
                {active.authorName && (
                  <div className="flex justify-between gap-2">
                    <span className="text-white/55">Shared by</span>
                    <span className="text-white/90">{active.authorName}</span>
                  </div>
                )}
                {active.channelLabel && (
                  <div className="flex justify-between gap-2">
                    <span className="text-white/55">Channel</span>
                    <span className="text-white/90">#{active.channelLabel}</span>
                  </div>
                )}
              </div>

              <div className="space-y-2 border-t border-white/10 pt-4">
                <div className="text-[10px] uppercase tracking-wider text-white/45 mb-2">Actions</div>
                {active.editHref && (
                  <a
                    href={active.editHref}
                    className="flex w-full items-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
                  >
                    <PencilIcon className="size-3.5" />
                    Edit in Payload Admin
                  </a>
                )}
                {active.onJumpToContext && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChange(false)
                      active.onJumpToContext?.()
                    }}
                    className="flex w-full items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white hover:bg-white/10 transition-colors"
                  >
                    <MessageSquareIcon className="size-3.5" />
                    Jump to Chat Message
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="flex w-full items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white hover:bg-white/10 transition-colors"
                >
                  {copied ? <CheckIcon className="size-3.5 text-emerald-400" /> : <CopyIcon className="size-3.5" />}
                  {copied ? 'Copied URL!' : 'Copy Direct URL'}
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="flex w-full items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white hover:bg-white/10 transition-colors"
                >
                  <DownloadIcon className="size-3.5" />
                  Download Original
                </button>
                <a
                  href={active.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex w-full items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white hover:bg-white/10 transition-colors"
                >
                  <ExternalLinkIcon className="size-3.5" />
                  Open Raw File in New Tab
                </a>
              </div>
            </div>
          </aside>
        )}
      </DialogContent>
    </Dialog>
  )
}
