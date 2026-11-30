'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FolderOpen, Loader2 } from 'lucide-react'
import { logClientError } from '@/utilities/logClientError'
import {
  extractFilesFromMessages,
  resolveChannelSlugParam,
  type ExtractedFileItem,
} from '@/utilities/channelFiles'
import { MediaFilterBar, type MediaTypeFilter } from '@/components/MediaBrowser/MediaFilterBar'
import {
  MediaGridViewer,
  matchesMediaFilter,
  type MediaBrowserItem,
} from '@/components/MediaBrowser/MediaGridViewer'
import type { ChatChannel } from '../types'

// Always fetch same-origin so tenant subdomain session cookies ride along.
const SERVER_URL = ''
const MESSAGE_BATCH_SIZE = 60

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

type Scope = 'channel' | 'space'

/**
 * Files applet — shared infinite-scroll library for a channel or the whole space.
 *
 * Uses the common MediaBrowser control library (MediaFilterBar + MediaGridViewer
 * + ImageLightbox) for consistent filtering, Prev/Next viewing, and infinite
 * scroll pagination across both Spaces Files and /dashboard/media.
 */
export function FilesBrowser({ channelSlug, spaceId, channels, onJumpToMessage }: FilesBrowserProps) {
  const [files, setFiles] = useState<ExtractedFileItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [scope, setScope] = useState<Scope>('channel')
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [query, setQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<MediaTypeFilter>('all')
  const abortRef = useRef<AbortController | null>(null)

  const channelNames = useMemo(() => {
    const map = new Map<string, string>()
    ;(channels || []).forEach((c) => map.set(c.slug, c.name))
    return map
  }, [channels])

  const resolvedChannelSlug = useMemo(
    () => resolveChannelSlugParam(channelSlug, channels),
    [channelSlug, channels],
  )

  const fetchBatch = useCallback(
    async (targetPage: number, append: boolean) => {
      if (!spaceId || (scope === 'channel' && !resolvedChannelSlug)) {
        setFiles([])
        setHasMore(false)
        setLoading(false)
        return
      }
      abortRef.current?.abort()
      const ctrl = new AbortController()
      abortRef.current = ctrl

      if (append) setLoadingMore(true)
      else setLoading(true)
      setError(null)

      try {
        const channelFilter =
          scope === 'channel'
            ? `&where[channel][equals]=${encodeURIComponent(resolvedChannelSlug as string)}`
            : ''
        const res = await fetch(
          `${SERVER_URL}/api/messages?where[space][equals]=${spaceId}` +
            channelFilter +
            `&sort=-createdAt&limit=${MESSAGE_BATCH_SIZE}&page=${targetPage}&depth=1`,
          { signal: ctrl.signal, credentials: 'include' },
        )
        if (!res.ok) throw new Error(`Failed to load files (${res.status})`)
        const data = await res.json()
        const docs: Array<Record<string, unknown>> = Array.isArray(data?.docs) ? data.docs : []
        const extracted = extractFilesFromMessages(docs, resolvedChannelSlug || '')

        const totalPages = typeof data?.totalPages === 'number' ? data.totalPages : 1
        setPage(targetPage)
        setHasMore(targetPage < totalPages)

        if (append) {
          setFiles((prev) => {
            const seen = new Set(prev.map((x) => x.key))
            return [...prev, ...extracted.filter((x) => !seen.has(x.key))]
          })
        } else {
          setFiles(extracted)
        }
      } catch (e) {
        if ((e as Error).name !== 'AbortError') {
          const msg = (e as Error).message || 'Failed to load files'
          setError(msg)
          logClientError({
            source: 'FilesBrowser/load',
            message: msg,
            details: `scope=${scope} channel=${resolvedChannelSlug ?? ''} space=${spaceId ?? ''} page=${targetPage}`,
            spaceId,
          })
        }
      } finally {
        if (!ctrl.signal.aborted) {
          setLoading(false)
          setLoadingMore(false)
        }
      }
    },
    [resolvedChannelSlug, spaceId, scope],
  )

  useEffect(() => {
    void fetchBatch(1, false)
    return () => abortRef.current?.abort()
  }, [fetchBatch])

  const handleLoadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore) return
    void fetchBatch(page + 1, true)
  }, [fetchBatch, page, hasMore, loading, loadingMore])

  const visibleItems: MediaBrowserItem[] = useMemo(() => {
    return files
      .filter((f) =>
        matchesMediaFilter(
          {
            filename: f.filename,
            caption: f.caption,
            authorName: f.authorName,
            mimeType: f.mimeType,
            isImage: f.isImage,
            isVideo: f.mimeType.startsWith('video/'),
          },
          query,
          typeFilter,
        ),
      )
      .map((f) => ({
        key: f.key,
        url: f.url,
        filename: f.filename,
        caption: f.caption,
        mimeType: f.mimeType,
        filesize: f.filesize,
        authorName: f.authorName,
        channelLabel:
          scope === 'space' && f.channelSlug
            ? channelNames.get(f.channelSlug) || f.channelSlug
            : undefined,
        isImage: f.isImage,
        isVideo: f.mimeType.startsWith('video/'),
        onJumpToContext: onJumpToMessage
          ? () => onJumpToMessage(f.messageId, f.channelSlug)
          : undefined,
        contextTooltip: f.messageSnippet ? `In context: "${f.messageSnippet}…"` : 'View in chat',
      }))
  }, [files, query, typeFilter, scope, channelNames, onJumpToMessage])

  const ScopeToggle =
    channels && channels.length > 1 ? (
      <div className="flex items-center gap-0.5 rounded-lg border border-border p-0.5 text-[11px]">
        <button
          type="button"
          onClick={() => setScope('channel')}
          className={`rounded-md px-2 py-1 font-medium transition-colors ${
            scope === 'channel' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          This channel
        </button>
        <button
          type="button"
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
          type="button"
          onClick={() => void fetchBatch(1, false)}
          className="rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-muted"
        >
          Retry
        </button>
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">
          Files{' '}
          <span className="text-muted-foreground">
            ({visibleItems.length}
            {visibleItems.length !== files.length ? ` / ${files.length}` : ''})
          </span>
        </h3>
        {ScopeToggle}
      </div>

      {files.length > 0 && (
        <MediaFilterBar
          query={query}
          onQueryChange={setQuery}
          typeFilter={typeFilter}
          onTypeFilterChange={setTypeFilter}
          searchPlaceholder="Filter by name, caption, or author…"
        />
      )}

      {files.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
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
      ) : (
        <MediaGridViewer
          items={visibleItems}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={handleLoadMore}
          density="compact"
        />
      )}
    </div>
  )
}
