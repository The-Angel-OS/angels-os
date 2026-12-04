'use client'

import React, { useState } from 'react'

type FrameSource = 'auto' | 'frame1' | 'frame2' | 'frame3'

const VIBE_PRESETS = [
  { label: 'SXM Chill Ch 55', value: 'SXM CHILL CH 55' },
  { label: 'SXM Chill · Sleep & Relax', value: 'SXM CHILL CH 55 · SLEEP & RELAX' },
  { label: 'Quiet Drive · Sleep & Relax', value: 'QUIET DRIVE · SLEEP & RELAX' },
  { label: 'Rainy Drive', value: 'RAINY DRIVE' },
]

export interface YouTubeThumbnailUpdaterProps {
  tenantId: number
  videoId: string
  initialHeadline: string
  initialDateBadge: string
  initialVibeTag?: string
  initiallyEnhanced?: boolean
}

export const YouTubeThumbnailUpdater: React.FC<YouTubeThumbnailUpdaterProps> = ({
  tenantId,
  videoId,
  initialHeadline,
  initialDateBadge,
  initialVibeTag = '',
  initiallyEnhanced = false,
}) => {
  const [open, setOpen] = useState(false)
  const [headline, setHeadline] = useState(initialHeadline)
  const [dateBadge, setDateBadge] = useState(initialDateBadge)
  const [vibeTag, setVibeTag] = useState(initialVibeTag)
  const [frameSource, setFrameSource] = useState<FrameSource>('auto')
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [enhanced, setEnhanced] = useState(initiallyEnhanced)
  const [loading, setLoading] = useState<'preview' | 'apply' | 'localize' | null>(null)
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const runLocalize = async () => {
    setLoading('localize')
    setStatusMsg(null)
    try {
      const res = await fetch('/api/youtube/thumbnails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'localize_one',
          tenantId,
          videoId,
          requireAutoDub: false,
          syncDescription: true,
          force: true,
        }),
      })
      const json = (await res.json()) as {
        ok?: boolean
        languagesTranslated?: string[]
        reason?: string
        error?: string
      }
      if (!res.ok || !json.ok) {
        setStatusMsg({
          kind: 'err',
          text: json.reason || json.error || `Localization failed (HTTP ${res.status})`,
        })
        return
      }
      setStatusMsg({
        kind: 'ok',
        text: `Published localized title & description to YouTube in ${json.languagesTranslated?.length || 20} languages (${(json.languagesTranslated || []).slice(0, 8).join(', ')}…)!`,
      })
    } catch (err) {
      setStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Network error localizing video.',
      })
    } finally {
      setLoading(null)
    }
  }

  const runAction = async (action: 'preview' | 'apply_one') => {
    setLoading(action === 'preview' ? 'preview' : 'apply')
    setStatusMsg(null)
    try {
      const res = await fetch('/api/youtube/thumbnails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action,
          tenantId,
          videoId,
          titleOverride: headline.trim(),
          dateBadgeOverride: dateBadge.trim(),
          vibeTagOverride: vibeTag.trim(),
          frameSource,
          force: true,
          includePreviewBase64: action === 'preview',
        }),
      })
      const json = (await res.json()) as {
        ok?: boolean
        previewBase64?: string
        bytes?: number
        reason?: string
        error?: string
      }
      if (!res.ok || !json.ok) {
        setStatusMsg({
          kind: 'err',
          text: json.reason || json.error || `Request failed (HTTP ${res.status})`,
        })
        return
      }
      if (action === 'preview' && json.previewBase64) {
        setPreviewUrl(json.previewBase64)
        setStatusMsg({
          kind: 'ok',
          text: `Preview ready (${Math.round((json.bytes || 0) / 1024)} KB · 1280×720 JPEG).`,
        })
      } else if (action === 'apply_one') {
        setEnhanced(true)
        setStatusMsg({
          kind: 'ok',
          text: `Updated YouTube thumbnail live (${Math.round((json.bytes || 0) / 1024)} KB)! YouTube Studio reflects it immediately.`,
        })
      }
    } catch (err) {
      setStatusMsg({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Network error updating thumbnail.',
      })
    } finally {
      setLoading(null)
    }
  }

  return (
    <div className="container my-4">
      <div className="rounded-xl border border-border bg-card/80 p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-semibold text-foreground">
              YouTube Thumbnail Enhancer
            </span>
            {enhanced && (
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-500">
                Enhanced
              </span>
            )}
            <span className="text-xs text-muted-foreground hidden sm:inline">
              ID: <code>{videoId}</code>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground transition hover:opacity-90"
          >
            {open ? 'Hide Thumbnail Controls' : 'Update Thumbnail'}
          </button>
        </div>

        {open && (
          <div className="mt-4 space-y-4 border-t border-border pt-4">
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  Friendly Thumbnail Title (Top)
                </label>
                <input
                  type="text"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  maxLength={60}
                  placeholder="e.g. QUIET RAINY DRIVE TO WILLISTON"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  Date / Time Pill (Below Title)
                </label>
                <input
                  type="text"
                  value={dateBadge}
                  onChange={(e) => setDateBadge(e.target.value)}
                  maxLength={40}
                  placeholder="e.g. NOV 20, 2026 · 6:35 PM"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">
                Vibe / Radio Pill (Optional — appears beside Date Pill)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={vibeTag}
                  onChange={(e) => setVibeTag(e.target.value)}
                  maxLength={36}
                  placeholder="e.g. SXM CHILL CH 55 · SLEEP & RELAX"
                  className="min-w-[240px] flex-1 rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground"
                />
                {VIBE_PRESETS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    onClick={() => setVibeTag(p.value)}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                      vibeTag === p.value
                        ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                        : 'border-border bg-muted/50 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
                {vibeTag && (
                  <button
                    type="button"
                    onClick={() => setVibeTag('')}
                    className="rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-medium text-muted-foreground mr-1">Base Frame:</span>
                {(
                  [
                    ['auto', 'Auto (Clean)'],
                    ['frame1', 'YT Frame 1'],
                    ['frame2', 'YT Frame 2'],
                    ['frame3', 'YT Frame 3'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setFrameSource(val)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                      frameSource === val
                        ? 'border-primary bg-primary/15 text-primary'
                        : 'border-border bg-background text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={loading !== null}
                  onClick={() => void runLocalize()}
                  className="rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/25 disabled:opacity-50"
                >
                  {loading === 'localize' ? 'Translating 20 Languages…' : 'Sync 20-Lang Auto-Dub SEO'}
                </button>
                <button
                  type="button"
                  disabled={loading !== null}
                  onClick={() => void runAction('preview')}
                  className="rounded-lg border border-border bg-secondary px-3.5 py-1.5 text-xs font-semibold text-secondary-foreground transition hover:opacity-90 disabled:opacity-50"
                >
                  {loading === 'preview' ? 'Rendering…' : 'Preview 1280×720'}
                </button>
                <button
                  type="button"
                  disabled={loading !== null}
                  onClick={() => void runAction('apply_one')}
                  className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
                >
                  {loading === 'apply' ? 'Pushing to YouTube…' : 'Push to YouTube'}
                </button>
              </div>
            </div>

            {statusMsg && (
              <div
                className={`rounded-lg px-3 py-2 text-xs font-medium ${
                  statusMsg.kind === 'ok'
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-destructive/15 text-destructive'
                }`}
              >
                {statusMsg.text}
              </div>
            )}

            {previewUrl && (
              <div className="overflow-hidden rounded-lg border border-border bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt="Enhanced YouTube thumbnail preview"
                  className="aspect-video w-full object-contain"
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
