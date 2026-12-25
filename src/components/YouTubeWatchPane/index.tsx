'use client'

import {WatchMemory} from '../shop/WatchMemory'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Clock, ExternalLink, FileText, Film, Maximize2, Play, Search, Sparkles, X } from 'lucide-react'
import { formatTimestamp, type TranscriptSegment } from '@/utilities/transcriptUtils'
import {
  classifyVideoLength,
  formatDurationLabel,
  normalizePostVideoMeta,
  type PostVideoMeta,
} from '@/utilities/videoMeta'

export interface YouTubeWatchPaneProps {
  tenantId?: number
  postId?: number
  videoId: string
  title?: string
  sourceUrl?: string | null
  durationSeconds?: number | null
  videoMeta?: PostVideoMeta | Record<string, unknown> | null
  transcriptSegments?: TranscriptSegment[]
}

/**
 * Clean, uncluttered YouTube-esque Watch Pane for Angel OS video posts.
 *
 * - Sticky 16:9 privacy-enhanced YouTube embed (`youtube-nocookie.com`) wired to
 *   the YouTube IFrame postMessage API (`seekTo`) so clicking any clip pointer or
 *   transcript timestamp jumps in-place without reloading the iframe.
 * - Reads `?t=<seconds>` from the URL on mount (falling back to `featuredStartSec`)
 *   and updates `?t=` via `history.replaceState` when jumping so every clip is shareable.
 * - Surfaces duration pill (`04:12`, `3:18:05`), `Road Trip · 3h+` badge, and a
 *   "Jump to Best Part" button when `featuredStartSec > 0`.
 */
export const YouTubeWatchPane: React.FC<YouTubeWatchPaneProps> = ({
  videoId, tenantId, postId,
  title,
  sourceUrl,
  durationSeconds,
  videoMeta,
  transcriptSegments = [],
}) => {
  const normalizedMeta = useMemo(
    () => normalizePostVideoMeta(videoMeta, durationSeconds),
    [videoMeta, durationSeconds],
  )
  const clips = normalizedMeta?.clips ?? []
  const durationLabel =
    normalizedMeta?.durationLabel || formatDurationLabel(durationSeconds)
  const lengthBucket =
    normalizedMeta?.lengthBucket || classifyVideoLength(durationSeconds)
  const featuredStartSec = normalizedMeta?.featuredStartSec ?? 0
  const hasSideRail = clips.length > 0 || transcriptSegments.length > 0

  // Default to full-width Theater Mode; user toggles Clips / Transcript rail on demand
  const [showSideRail, setShowSideRail] = useState(false)
  const [activeTab, setActiveTab] = useState<'clips' | 'transcript'>(
    clips.length > 0 ? 'clips' : 'transcript',
  )
  const [initialStartSec, setInitialStartSec] = useState<number>(featuredStartSec)
  const [activeSec, setActiveSec] = useState<number>(featuredStartSec)
  const [query, setQuery] = useState('')
  const iframeRef = useRef<HTMLIFrameElement | null>(null)

  // Read `?t=` on mount so deep-linked timestamps cue immediately
  useEffect(() => {
    if (typeof window === 'undefined') return
    const sp = new URLSearchParams(window.location.search)
    const rawT = sp.get('t')
    if (rawT) {
      const parsed = Number.parseInt(rawT.replace(/s$/i, ''), 10)
      if (Number.isFinite(parsed) && parsed >= 0) {
        setInitialStartSec(parsed)
        setActiveSec(parsed)
      }
    }
  }, [])

  const embedSrc = useMemo(() => {
    const params = new URLSearchParams({
      rel: '0',
      modestbranding: '1',
      enablejsapi: '1',
    })
    if (initialStartSec > 0) {
      params.set('start', String(initialStartSec))
    }
    return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?${params.toString()}`
  }, [videoId, initialStartSec])

  const seekTo = useCallback((sec: number) => {
    const targetSec = Math.max(0, Math.floor(sec))
    setActiveSec(targetSec)

    // Update URL ?t= without scrolling or page reload
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href)
        if (targetSec > 0) {
          url.searchParams.set('t', String(targetSec))
        } else {
          url.searchParams.delete('t')
        }
        window.history.replaceState({}, '', url.toString())
      } catch {
        // Ignore history errors
      }
    }

    // Send YouTube IFrame postMessage commands (no external script required)
    const win = iframeRef.current?.contentWindow
    if (win) {
      try {
        win.postMessage(
          JSON.stringify({ event: 'command', func: 'seekTo', args: [targetSec, true] }),
          '*',
        )
        win.postMessage(
          JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
          '*',
        )
      } catch {
        // Fallback: update start param
        setInitialStartSec(targetSec)
      }
    }
  }, [])

  const filteredTranscript = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return transcriptSegments
    const terms = q.split(/\s+/).filter(Boolean)
    return transcriptSegments.filter((seg) => {
      const hay = `${seg.speaker ? `${seg.speaker} ` : ''}${seg.text}`.toLowerCase()
      return terms.every((t) => hay.includes(t))
    })
  }, [transcriptSegments, query])

  const externalWatchUrl =
    sourceUrl || `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`

  return (
    <div className="w-full">
      {tenantId && postId ? <WatchMemory key={tenantId+'-'+postId+'-'+videoId} post={postId} video={videoId} tenant={tenantId} frame={iframeRef} seek={seekTo} request={(path,init)=>fetch(path,init)}/> : null}
      {/* Top metadata bar: duration, Road Trip badge, Jump to Best Part, Watch on YouTube */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {durationLabel && (
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 px-2.5 py-1 font-mono font-semibold text-foreground">
              <Clock className="h-3.5 w-3.5 text-muted-foreground" />
              {durationLabel}
            </span>
          )}
          {lengthBucket === 'road-trip' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-500/40 px-2.5 py-1 font-semibold text-amber-600 dark:text-amber-300">
              Road Trip · 3h+
            </span>
          )}
          {normalizedMeta?.channelTitle && (
            <span className="text-muted-foreground">
              Channel: <strong className="text-foreground">{normalizedMeta.channelTitle}</strong>
            </span>
          )}
          {clips.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('clips')
                setShowSideRail((prev) => (prev && activeTab === 'clips' ? false : true))
              }}
              className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 font-medium text-sky-600 dark:text-sky-300 transition hover:bg-sky-500/20"
            >
              <Film className="h-3 w-3" />
              {clips.length} {clips.length === 1 ? 'Clip Indexed' : 'Clips Indexed'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {featuredStartSec > 0 && (
            <button
              type="button"
              onClick={() => seekTo(featuredStartSec)}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground shadow-sm transition hover:opacity-90"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Jump to Best Part ({formatTimestamp(featuredStartSec)})
            </button>
          )}
          {hasSideRail && (
            <button
              type="button"
              onClick={() => setShowSideRail((prev) => !prev)}
              aria-expanded={showSideRail}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                showSideRail
                  ? 'border-primary/50 bg-primary/15 text-primary'
                  : 'border-border bg-card text-foreground hover:bg-muted'
              }`}
            >
              {showSideRail ? (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  Theater Mode
                </>
              ) : clips.length > 0 && transcriptSegments.length > 0 ? (
                <>
                  <FileText className="h-3.5 w-3.5" />
                  Clips ({clips.length}) &amp; Transcript ({transcriptSegments.length})
                </>
              ) : transcriptSegments.length > 0 ? (
                <>
                  <FileText className="h-3.5 w-3.5" />
                  Transcript ({transcriptSegments.length})
                </>
              ) : (
                <>
                  <Film className="h-3.5 w-3.5" />
                  Clips ({clips.length})
                </>
              )}
            </button>
          )}
          <a
            href={activeSec > 0 ? `${externalWatchUrl}${externalWatchUrl.includes('?') ? '&' : '?'}t=${activeSec}` : externalWatchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground transition hover:text-foreground"
          >
            YouTube
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      </div>

      {/* Responsive YouTube-esque Watch Area: Theater Mode by default, 8/4 split when toggled */}
      <div className={hasSideRail && showSideRail ? 'grid grid-cols-1 gap-5 lg:grid-cols-12 items-start' : 'w-full'}>
        {/* Left: Sticky 16:9 Player */}
        <div className={hasSideRail && showSideRail ? 'lg:col-span-8 lg:sticky lg:top-20' : 'w-full'}>
          <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-border bg-black shadow-md">
            <iframe
              ref={iframeRef}
              src={embedSrc}
              title={title || 'YouTube Video'}
              className="absolute inset-0 h-full w-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
            />
          </div>
          {normalizedMeta?.hookSummary && (
            <p className="mt-3 rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 text-sm text-muted-foreground">
              <span className="mr-1.5 font-semibold text-foreground">Framed Highlight:</span>
              {normalizedMeta.hookSummary}
            </p>
          )}
        </div>

        {/* Right: Tabbed Clip Pointers & Interactive Transcript Rail (toggled on demand) */}
        {hasSideRail && showSideRail && (
          <aside className="lg:col-span-4 rounded-xl border border-border bg-card shadow-sm overflow-hidden flex flex-col max-h-[540px]">
            <div className="flex items-center border-b border-border bg-muted/30">
              {clips.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('clips')}
                  className={`flex-1 px-3 py-2.5 text-xs font-semibold uppercase tracking-wide transition ${
                    activeTab === 'clips'
                      ? 'border-b-2 border-primary bg-card text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Clips ({clips.length})
                </button>
              )}
              {transcriptSegments.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('transcript')}
                  className={`flex-1 px-3 py-2.5 text-xs font-semibold uppercase tracking-wide transition ${
                    activeTab === 'transcript'
                      ? 'border-b-2 border-primary bg-card text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Transcript ({transcriptSegments.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowSideRail(false)}
                title="Close panel (Theater Mode)"
                aria-label="Close transcript panel"
                className="px-2.5 py-2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {activeTab === 'clips' && clips.length > 0 ? (
              <div className="divide-y divide-border overflow-y-auto">
                {clips.map((clip, idx) => {
                  const isActive = activeSec === clip.startSec
                  const originHref = clip.originalUrl || clip.sourceUrl
                  const handleLabel = clip.originalPoster || clip.creatorHandle
                  const platformLabel =
                    clip.platform === 'tiktok'
                      ? 'TikTok'
                      : clip.platform === 'instagram'
                        ? 'IG'
                        : clip.platform === 'reddit'
                          ? 'Reddit'
                          : clip.platform === 'x'
                            ? 'X'
                            : 'Source'
                  return (
                    <div
                      key={`${clip.startSec}-${idx}`}
                      className={`p-3 transition ${isActive ? 'bg-primary/5' : 'hover:bg-muted/40'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => seekTo(clip.startSec)}
                          className="flex items-start gap-2 text-left flex-1 min-w-0 group"
                        >
                          <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-primary group-hover:bg-primary group-hover:text-primary-foreground transition">
                            <Play className="h-2.5 w-2.5 fill-current" />
                            {formatTimestamp(clip.startSec) || '00:00'}
                          </span>
                          <span className="text-sm font-medium text-foreground leading-snug">
                            {clip.title}
                          </span>
                        </button>
                        {originHref && (
                          <a
                            href={originHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={handleLabel || 'Original Source'}
                            className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                          >
                            {platformLabel} ↗
                          </a>
                        )}
                      </div>
                      {(handleLabel || (clip.lcdCount && clip.lcdCount > 1) || clip.firstSeenDate) && (
                        <div className="mt-1 pl-[54px] flex flex-wrap items-center gap-1.5 text-[10px]">
                          {handleLabel && (
                            <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
                              {handleLabel}
                            </span>
                          )}
                          {clip.lcdCount && clip.lcdCount > 1 && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-600 dark:text-amber-300">
                              LCD · {clip.lcdCount} videos
                            </span>
                          )}
                          {clip.firstSeenDate && (
                            <span className="text-muted-foreground">First seen {clip.firstSeenDate}</span>
                          )}
                        </div>
                      )}
                      {clip.summary && (
                        <p className="mt-1 pl-[54px] text-xs text-muted-foreground leading-relaxed">
                          {clip.summary}
                        </p>
                      )}
                      {clip.provenanceNote && (
                        <p className="mt-0.5 pl-[54px] text-[11px] italic text-sky-600 dark:text-sky-300">
                          Origin: {clip.provenanceNote}
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="flex flex-col flex-1 min-h-0">
                <div className="border-b border-border p-2.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Jump by keyword..."
                      className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery('')}
                        aria-label="Clear transcript search"
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="divide-y divide-border/60 overflow-y-auto">
                  {filteredTranscript.slice(0, 200).map((seg, idx) => (
                    <button
                      key={`${seg.startSec}-${idx}`}
                      type="button"
                      onClick={() => seekTo(seg.startSec)}
                      className="flex w-full items-start gap-2.5 px-3 py-2 text-left text-xs transition hover:bg-muted/40"
                    >
                      <span className="shrink-0 font-mono font-semibold text-primary">
                        {formatTimestamp(seg.startSec) || '00:00'}
                      </span>
                      <span className="text-muted-foreground leading-relaxed">{seg.text}</span>
                    </button>
                  ))}
                  {filteredTranscript.length === 0 && (
                    <p className="p-4 text-center text-xs text-muted-foreground">
                      No matching transcript lines.
                    </p>
                  )}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  )
}
