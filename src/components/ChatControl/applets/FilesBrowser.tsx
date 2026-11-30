'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FolderOpen, FileText, Download, MessageSquare, Loader2, Hash } from 'lucide-react'
import { logClientError } from '@/utilities/logClientError'
import {
  extractFilesFromMessages,
  resolveChannelSlugParam,
  type ExtractedFileItem,
} from '@/utilities/channelFiles'
import type { ChatChannel } from '../types'
import { ImageLightbox, type LightboxImage } from '../ImageLightbox'

// Relative URLs — NEXT_PUBLIC_SERVER_URL points at the apex, so on a tenant
// subdomain (clearwater-cruisin.spacesangels.com) an absolute URL is cross-origin
// and the session cookie doesn't ride along → 401/403 → "Couldn't load files".
// Same gotcha + fix as useSpaces.ts / useChat.ts: always fetch same-origin.
const SERVER_URL = ''

interface FilesBrowserProps {
  /** Channel slug — messages are keyed by channel slug (matches useChat). */
  channelSlug?: string
  spaceId?: string | null
  /** All channels in the space — powers the "All channels" scope + slug→name labels. */
  channels?: ChatChannel[]
  /**
   * Switch to the chat view and scroll to the source message. When the file came
   * from another channel (space scope), `channelSlug` tells the host to switch
   * channels first.
   */
  onJumpToMessage?: (messageId: string, channelSlug?: string) => void
}

type FileItem = ExtractedFileItem

type Scope = 'channel' | 'space'

function formatSize(bytes?: number): string {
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

/**
 * Files applet — the shared library for a channel, or the whole space.
 *
 * Reads every message attachment (Media on Messages.attachments) and renders each
 * file/image with a link back to its source message in context. The scope toggle
 * widens from the active channel to all channels in the space; in space scope each
 * file is labelled with the channel it lives in and the jump-back switches channels.
 */
export function FilesBrowser({ channelSlug, spaceId, channels, onJumpToMessage }: FilesBrowserProps) {
  const [files, setFiles] = useState<FileItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [scope, setScope] = useState<Scope>('channel')
  const [viewerOpen, setViewerOpen] = useState(false)
  const [viewerIndex, setViewerIndex] = useState(0)
  const abortRef = useRef<AbortController | null>(null)

  const lightboxItems: LightboxImage[] = useMemo(
    () =>
      files.map((f) => ({
        url: f.url,
        alt: f.caption || f.filename,
        filename: f.filename,
        mimeType: f.mimeType,
        isImage: f.isImage,
      })),
    [files],
  )

  const openViewerAt = useCallback((idx: number) => {
    setViewerIndex(idx)
    setViewerOpen(true)
  }, [])

  // slug → display name, for the per-file channel chips in space scope.
  const channelNames = useMemo(() => {
    const map = new Map<string, string>()
    ;(channels || []).forEach((c) => map.set(c.slug, c.name))
    return map
  }, [channels])

  const resolvedChannelSlug = useMemo(
    () => resolveChannelSlugParam(channelSlug, channels),
    [channelSlug, channels],
  )

  const load = useCallback(async () => {
    if (!spaceId || (scope === 'channel' && !resolvedChannelSlug)) {
      setFiles([])
      setLoading(false)
      return
    }
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setLoading(true)
    setError(null)
    try {
      const channelFilter =
        scope === 'channel'
          ? `&where[channel][equals]=${encodeURIComponent(resolvedChannelSlug as string)}`
          : ''
      const res = await fetch(
        `${SERVER_URL}/api/messages?where[space][equals]=${spaceId}` +
          channelFilter +
          `&sort=-createdAt&limit=300&depth=1`,
        { signal: ctrl.signal, credentials: 'include' },
      )
      if (!res.ok) throw new Error(`Failed to load files (${res.status})`)
      const data = await res.json()
      const docs: Array<Record<string, unknown>> = Array.isArray(data?.docs) ? data.docs : []

      setFiles(extractFilesFromMessages(docs, resolvedChannelSlug || ''))
    } catch (e) {
      if ((e as Error).name !== 'AbortError') {
        const msg = (e as Error).message || 'Failed to load files'
        setError(msg)
        // User action (opened the file viewer) → route to logError, not console.
        logClientError({
          source: 'FilesBrowser/load',
          message: msg,
          details: `scope=${scope} channel=${resolvedChannelSlug ?? ''} space=${spaceId ?? ''}`,
          spaceId,
        })
      }
    } finally {
      if (!ctrl.signal.aborted) setLoading(false)
    }
  }, [resolvedChannelSlug, spaceId, scope])

  useEffect(() => {
    load()
    return () => abortRef.current?.abort()
  }, [load])

  const ScopeToggle = (channels && channels.length > 1) ? (
    <div className="flex items-center gap-0.5 rounded-lg border border-border p-0.5 text-[11px]">
      <button
        onClick={() => setScope('channel')}
        className={`rounded-md px-2 py-1 font-medium transition-colors ${
          scope === 'channel' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
        }`}
      >
        This channel
      </button>
      <button
        onClick={() => setScope('space')}
        className={`rounded-md px-2 py-1 font-medium transition-colors ${
          scope === 'space' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
        }`}
      >
        All channels
      </button>
    </div>
  ) : null

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-muted-foreground">
        <Loader2 size={20} className="animate-spin" />
        <span className="ml-2 text-xs">Loading files…</span>
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-xs text-destructive">Couldn&rsquo;t load files. Please try again.</p>
        <button
          onClick={load}
          className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted"
        >
          Retry
        </button>
      </div>
    )
  }

  if (files.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
        {ScopeToggle && <div className="mb-4">{ScopeToggle}</div>}
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-muted/50">
          <FolderOpen size={32} className="text-muted-foreground/40" />
        </div>
        <h3 className="text-sm font-semibold text-foreground">No files yet</h3>
        <p className="mt-1 max-w-xs text-xs text-muted-foreground">
          {scope === 'space'
            ? 'Shared files and media across this space will appear here.'
            : 'Shared files and media for this channel will appear here. Drop files into the chat to start building your library.'}
        </p>
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">
          Files <span className="text-muted-foreground">({files.length})</span>
        </h3>
        {ScopeToggle}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {files.map((f, idx) => (
          <div
            key={f.key}
            className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card transition-colors hover:border-primary/40"
          >
            {/* Preview — opens shared Prev/Next lightbox viewer instead of popping a new browser tab */}
            <button
              type="button"
              onClick={() => openViewerAt(idx)}
              className="relative flex aspect-video w-full items-center justify-center overflow-hidden bg-muted/40 cursor-pointer"
              title={`Preview ${f.filename}`}
            >
              {f.isImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={f.url}
                  alt={f.caption || f.filename}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
              ) : (
                <div className="flex flex-col items-center gap-1 text-muted-foreground">
                  <FileText size={28} />
                  <span className="text-[10px] uppercase">
                    {f.filename.split('.').pop()?.slice(0, 5) || 'file'}
                  </span>
                </div>
              )}
            </button>

            {/* Meta */}
            <div className="flex flex-1 flex-col gap-1 p-2.5">
              <button
                type="button"
                onClick={() => openViewerAt(idx)}
                className="truncate text-left text-xs font-medium hover:text-primary"
                title={f.filename}
              >
                {f.caption || f.filename}
              </button>
              <p className="text-[10px] text-muted-foreground">
                {[formatSize(f.filesize), f.authorName].filter(Boolean).join(' · ')}
              </p>

              {scope === 'space' && f.channelSlug && (
                <span className="inline-flex w-fit items-center gap-0.5 rounded-full bg-muted px-1.5 py-0.5 text-[9px] font-medium text-muted-foreground">
                  <Hash size={9} />
                  {channelNames.get(f.channelSlug) || f.channelSlug}
                </span>
              )}

              <div className="mt-auto flex items-center justify-between pt-1">
                {onJumpToMessage ? (
                  <button
                    onClick={() => onJumpToMessage(f.messageId, f.channelSlug)}
                    className="flex items-center gap-1 text-[10px] font-medium text-primary hover:underline"
                    title={f.messageSnippet ? `In context: "${f.messageSnippet}…"` : 'View in chat'}
                  >
                    <MessageSquare size={11} />
                    In context
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => openViewerAt(idx)}
                  className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                  title={`View ${f.filename} in lightbox`}
                >
                  <Download size={11} />
                  View
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      <ImageLightbox
        images={lightboxItems}
        initialIndex={viewerIndex}
        open={viewerOpen}
        onOpenChange={setViewerOpen}
      />
    </div>
  )
}
