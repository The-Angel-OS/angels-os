'use client'

import React, { useState } from 'react'
import { useRouter } from 'next/navigation'

type FrameSource = 'auto' | 'frame1' | 'frame2' | 'frame3'
type DigestPreset = 'trip_memoir' | 'history_dossier' | 'creator_doc'
type BusyAction =
  | null
  | 'pull_transcript'
  | 'update_description'
  | 'run_digest'
  | 'push_description'
  | 'localize_one'
  | 'update_title'
  | 'preview'
  | 'apply_one'
  | 'full_pipeline'
  | 'sync_channel'

const VIBE_PRESETS = [
  { label: 'SXM Chill Ch 55', value: 'SXM CHILL CH 55' },
  { label: 'SXM Chill · Sleep & Relax', value: 'SXM CHILL CH 55 · SLEEP & RELAX' },
  { label: 'Quiet Drive · Sleep & Relax', value: 'QUIET DRIVE · SLEEP & RELAX' },
  { label: 'Rainy Drive', value: 'RAINY DRIVE' },
]

const DIGEST_TEMPLATES: Array<{ id: DigestPreset; label: string }> = [
  { id: 'trip_memoir', label: 'Trip Memoir / Ride-Along' },
  { id: 'history_dossier', label: 'Deep Analysis / Research Dossier' },
  { id: 'creator_doc', label: 'Standard Creator Digest' },
]

export interface YouTubeThumbnailUpdaterProps {
  tenantId: number
  postId: number | string
  videoId: string
  initialVideoTitle?: string
  initialHeadline: string
  initialDateBadge: string
  initialVibeTag?: string
  initiallyEnhanced?: boolean
  initialHasTranscript?: boolean
  initialHasDescription?: boolean
  initialHasDigest?: boolean
  initialIsLocalized?: boolean
  defaultDigestPreset?: DigestPreset
}

export const YouTubeThumbnailUpdater: React.FC<YouTubeThumbnailUpdaterProps> = ({
  tenantId,
  postId,
  videoId,
  initialVideoTitle = '',
  initialHeadline,
  initialDateBadge,
  initialVibeTag = '',
  initiallyEnhanced = false,
  initialHasTranscript = false,
  initialHasDescription = false,
  initialHasDigest = false,
  initialIsLocalized = false,
  defaultDigestPreset = 'trip_memoir',
}) => {
  const router = useRouter()
  const [open, setOpen] = useState(false)

  // Progressive stage completion states
  const [hasTranscript, setHasTranscript] = useState(initialHasTranscript)
  const [hasDescription, setHasDescription] = useState(initialHasDescription)
  const [hasDigest, setHasDigest] = useState(initialHasDigest)
  const [isLocalized, setIsLocalized] = useState(initialIsLocalized)
  const [enhanced, setEnhanced] = useState(initiallyEnhanced)

  // Controls
  const [digestPreset, setDigestPreset] = useState<DigestPreset>(defaultDigestPreset)
  const [includeDigestInPush, setIncludeDigestInPush] = useState(false)
  const [forceOverwriteDesc, setForceOverwriteDesc] = useState(false)
  const [videoTitle, setVideoTitle] = useState(initialVideoTitle)
  const [suggestedTitle, setSuggestedTitle] = useState<string | null>(null)
  const [headline, setHeadline] = useState(initialHeadline)
  const [dateBadge, setDateBadge] = useState(initialDateBadge)
  const [vibeTag, setVibeTag] = useState(initialVibeTag)
  const [frameSource, setFrameSource] = useState<FrameSource>('auto')
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [lastGeneratedDesc, setLastGeneratedDesc] = useState<string>('')

  const [busy, setBusy] = useState<BusyAction>(null)
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const postApi = async (payload: Record<string, unknown>) => {
    const res = await fetch('/api/youtube/thumbnails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ tenantId, postId, videoId, ...payload }),
    })
    const raw = await res.text()
    try {
      const json = JSON.parse(raw) as Record<string, unknown>
      return { ok: res.ok && Boolean(json.ok), status: res.status, json }
    } catch {
      return {
        ok: false,
        status: res.status,
        json: {
          error:
            res.status === 524 || res.status === 504
              ? `Gateway timeout (HTTP ${res.status}) — please retry.`
              : `Server returned non-JSON response (HTTP ${res.status}).`,
        },
      }
    }
  }

  // Stage 1: Pull Transcript
  const handlePullTranscript = async (force = false): Promise<boolean> => {
    setBusy('pull_transcript')
    setStatusMsg(null)
    try {
      const { ok, json, status } = await postApi({ action: 'pull_transcript', force })
      if (!ok) {
        setStatusMsg({
          kind: 'err',
          text: String(json.reason || json.error || `Transcript fetch failed (HTTP ${status})`),
        })
        return false
      }
      setHasTranscript(true)
      const wc = json.wordCount ? ` (${json.wordCount} words)` : ''
      setStatusMsg({
        kind: 'ok',
        text: `Stage 1 complete: Transcript ready${wc}. Description & Deep Analysis controls are now unlocked.`,
      })
      router.refresh()
      return true
    } catch (e) {
      setStatusMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Network error.' })
      return false
    } finally {
      setBusy(null)
    }
  }

  // Stage 2: Update Description & Chapters on Post
  const handleUpdateDescription = async (): Promise<boolean> => {
    setBusy('update_description')
    setStatusMsg(null)
    try {
      const { ok, json, status } = await postApi({ action: 'update_description' })
      if (!ok) {
        setStatusMsg({
          kind: 'err',
          text: String(json.reason || json.error || `Description update failed (HTTP ${status})`),
        })
        return false
      }
      setHasDescription(true)
      if (typeof json.youtubeDescription === 'string') {
        setLastGeneratedDesc(json.youtubeDescription)
      }
      setStatusMsg({
        kind: 'ok',
        text: `Stage 2 complete: Post description & ${json.chaptersCount || 0} timestamped chapters updated!`,
      })
      router.refresh()
      return true
    } catch (e) {
      setStatusMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Network error.' })
      return false
    } finally {
      setBusy(null)
    }
  }

  // Stage 3: Run Digest / Deep Analysis Template
  const handleRunDigest = async (): Promise<boolean> => {
    setBusy('run_digest')
    setStatusMsg(null)
    try {
      const { ok, json, status } = await postApi({ action: 'run_digest', preset: digestPreset })
      if (!ok) {
        setStatusMsg({
          kind: 'err',
          text: String(json.reason || json.error || `Digest generation failed (HTTP ${status})`),
        })
        return false
      }
      setHasDigest(true)
      const suggested =
        typeof json.suggestedTitle === 'string' && json.suggestedTitle.trim()
          ? json.suggestedTitle.trim()
          : null
      if (suggested) {
        setSuggestedTitle(suggested)
      }
      setStatusMsg({
        kind: 'ok',
        text: `Stage 3 complete: Digest (${json.preset}) published to Post (${json.chars || 0} chars)!${suggested ? ` Suggested title ready below.` : ''}`,
      })
      router.refresh()
      return true
    } catch (e) {
      setStatusMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Network error.' })
      return false
    } finally {
      setBusy(null)
    }
  }

  // Update Video Title (Angel OS Post + YouTube)
  const handleUpdateTitle = async (): Promise<boolean> => {
    const clean = videoTitle.trim()
    if (!clean) {
      setStatusMsg({ kind: 'err', text: 'Enter a video title first.' })
      return false
    }
    setBusy('update_title')
    setStatusMsg(null)
    try {
      const { ok, json, status } = await postApi({
        action: 'update_title',
        title: clean,
        syncYouTube: true,
      })
      if (!ok) {
        setStatusMsg({
          kind: 'err',
          text: String(json.reason || json.error || `Title update failed (HTTP ${status})`),
        })
        return false
      }
      setStatusMsg({
        kind: 'ok',
        text: json.youtubeUpdated
          ? `Updated video title on BOTH Angel OS Post and YouTube!`
          : `Updated Angel OS Post title (YouTube OAuth not connected).`,
      })
      router.refresh()
      return true
    } catch (e) {
      setStatusMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Network error.' })
      return false
    } finally {
      setBusy(null)
    }
  }

  // Stage 4a: Push Description (Short + Chapters OR Full Digest + Chapters) back to YouTube
  const handlePushDescription = async (): Promise<boolean> => {
    setBusy('push_description')
    setStatusMsg(null)
    try {
      const { ok, json, status } = await postApi({
        action: 'push_description',
        ...(lastGeneratedDesc ? { descriptionOverride: lastGeneratedDesc } : {}),
        includeDigest: includeDigestInPush,
        force: forceOverwriteDesc || includeDigestInPush,
      })
      if (!ok) {
        setStatusMsg({
          kind: 'err',
          text: String(json.reason || json.error || `YouTube description push failed (HTTP ${status})`),
        })
        return false
      }
      setStatusMsg({
        kind: 'ok',
        text: json.skipped
          ? `Skipped YouTube description push (${json.reason}). Check "Overwrite existing chapters" to replace existing chapters.`
          : json.includedDigest
            ? 'Stage 4a complete: Full Digest Deep Analysis + Chapters pushed live to YouTube!'
            : 'Stage 4a complete: Short Overview + Chapters pushed live to YouTube!',
      })
      return true
    } catch (e) {
      setStatusMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Network error.' })
      return false
    } finally {
      setBusy(null)
    }
  }

  // Stage 4b: Push 20-Language Auto-Dub SEO Meta
  const handleLocalize = async (): Promise<boolean> => {
    setBusy('localize_one')
    setStatusMsg(null)
    try {
      const { ok, json, status } = await postApi({
        action: 'localize_one',
        requireAutoDub: false,
        syncDescription: true,
        force: true,
      })
      if (!ok) {
        setStatusMsg({
          kind: 'err',
          text: String(json.reason || json.error || `Localization failed (HTTP ${status})`),
        })
        return false
      }
      setIsLocalized(true)
      const langs = Array.isArray(json.languagesTranslated) ? json.languagesTranslated : []
      setStatusMsg({
        kind: 'ok',
        text: `Stage 4b complete: Pushed localized titles & descriptions to YouTube in ${langs.length} languages!`,
      })
      return true
    } catch (e) {
      setStatusMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Network error.' })
      return false
    } finally {
      setBusy(null)
    }
  }

  // Full 1 -> 4 Pipeline Runner
  const handleFullPipeline = async () => {
    setBusy('full_pipeline')
    setStatusMsg({ kind: 'ok', text: 'Running full pipeline: Stage 1 (Transcript)…' })
    try {
      if (!hasTranscript) {
        const s1 = await postApi({ action: 'pull_transcript', force: false })
        if (!s1.ok) {
          setStatusMsg({
            kind: 'err',
            text: `Stopped at Stage 1 (Transcript): ${s1.json.reason || 'No captions available'}`,
          })
          return
        }
        setHasTranscript(true)
      }

      setStatusMsg({ kind: 'ok', text: 'Stage 2/4: Building reciprocal description & chapters…' })
      const s2 = await postApi({ action: 'update_description' })
      if (s2.ok) {
        setHasDescription(true)
        if (typeof s2.json.youtubeDescription === 'string') {
          setLastGeneratedDesc(s2.json.youtubeDescription)
        }
      }

      setStatusMsg({ kind: 'ok', text: 'Stage 3/4: Generating Digest / Deep Analysis report…' })
      const s3 = await postApi({ action: 'run_digest', preset: digestPreset })
      if (s3.ok) {
        setHasDigest(true)
        if (typeof s3.json.suggestedTitle === 'string' && s3.json.suggestedTitle.trim()) {
          setSuggestedTitle(s3.json.suggestedTitle.trim())
        }
      }

      setStatusMsg({ kind: 'ok', text: 'Stage 4/4: Pushing description + 20-language SEO to YouTube…' })
      const s4 = await postApi({
        action: 'localize_one',
        requireAutoDub: false,
        syncDescription: true,
        force: true,
      })
      if (s4.ok) setIsLocalized(true)

      router.refresh()
      setStatusMsg({
        kind: 'ok',
        text: `Full pipeline complete! Transcript ✓ · Description ${s2.ok ? '✓' : '⚠'} · Digest ${s3.ok ? '✓' : '⚠'} · 20-Lang YouTube Push ${s4.ok ? '✓' : '⚠'}`,
      })
    } catch (e) {
      setStatusMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Pipeline error.' })
    } finally {
      setBusy(null)
    }
  }

  // Quick 1-click Channel Sync (ingests newly uploaded YouTube batch for this portal)
  const handleSyncChannel = async () => {
    setBusy('sync_channel')
    setStatusMsg(null)
    try {
      const { ok, json, status } = await postApi({ action: 'sync_channel' })
      if (!ok) {
        setStatusMsg({
          kind: 'err',
          text: String(json.error || `Channel sync failed (HTTP ${status})`),
        })
        return
      }
      const created = Number(json.created || 0)
      const skipped = Number(json.skipped || 0)
      const thumbs = Number(json.thumbnailsUpdated || 0)
      setStatusMsg({
        kind: 'ok',
        text: `Channel Sync complete: ${created} new video${created === 1 ? '' : 's'} ingested${thumbs > 0 ? `, ${thumbs} thumbnail overlay${thumbs === 1 ? '' : 's'} pushed` : ''}, ${skipped} already synced.`,
      })
      if (created > 0) router.refresh()
    } catch (e) {
      setStatusMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Network error.' })
    } finally {
      setBusy(null)
    }
  }

  // Stage 5: Thumbnail Enhancer
  const handleThumbnail = async (action: 'preview' | 'apply_one') => {
    setBusy(action)
    setStatusMsg(null)
    try {
      const { ok, json, status } = await postApi({
        action,
        titleOverride: headline.trim(),
        dateBadgeOverride: dateBadge.trim(),
        vibeTagOverride: vibeTag.trim(),
        frameSource,
        force: true,
        includePreviewBase64: action === 'preview',
      })
      if (!ok) {
        setStatusMsg({
          kind: 'err',
          text: String(json.reason || json.error || `Thumbnail ${action} failed (HTTP ${status})`),
        })
        return
      }
      if (action === 'preview' && typeof json.previewBase64 === 'string') {
        setPreviewUrl(json.previewBase64)
        setStatusMsg({
          kind: 'ok',
          text: `Preview ready (${Math.round(Number(json.bytes || 0) / 1024)} KB · 1280×720 JPEG).`,
        })
      } else if (action === 'apply_one') {
        setEnhanced(true)
        setStatusMsg({
          kind: 'ok',
          text: `Updated YouTube thumbnail & synced Post meta.image (${Math.round(Number(json.bytes || 0) / 1024)} KB)!`,
        })
        router.refresh()
      }
    } catch (e) {
      setStatusMsg({ kind: 'err', text: e instanceof Error ? e.message : 'Network error.' })
    } finally {
      setBusy(null)
    }
  }

  const Pill: React.FC<{ done: boolean; label: string }> = ({ done, label }) => (
    <span
      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
        done
          ? 'bg-emerald-500/15 text-emerald-400'
          : 'bg-muted text-muted-foreground'
      }`}
    >
      {done ? '✓' : '○'} {label}
    </span>
  )

  return (
    <div className="container my-4">
      <div className="rounded-xl border border-border bg-card/85 p-4 shadow-sm">
        {/* Compact Header Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-foreground">
              YouTube Studio Cockpit
            </span>
            <Pill done={hasTranscript} label="Transcript" />
            <Pill done={hasDescription} label="Chapters" />
            <Pill done={hasDigest} label="Digest" />
            <Pill done={isLocalized} label="20-Lang SEO" />
            <Pill done={enhanced} label="Thumbnail" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleSyncChannel()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-400 transition hover:bg-emerald-500/25 disabled:opacity-50"
            >
              {busy === 'sync_channel' ? 'Syncing Channel…' : '↻ Run Sync Now'}
            </button>
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground transition hover:opacity-90"
            >
              {open ? 'Hide Studio Controls' : 'Enhance Video & Thumbnail'}
            </button>
          </div>
        </div>

        {!open && statusMsg && (
          <div
            className={`mt-3 rounded-lg px-3 py-2 text-xs font-medium ${
              statusMsg.kind === 'ok'
                ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                : 'border border-destructive/30 bg-destructive/10 text-destructive'
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        {open && (
          <div className="mt-4 space-y-5 border-t border-border pt-4">
            {/* STAGES 1–4: Progressive Transcript -> Description -> Digest -> YouTube Push */}
            <div className="rounded-lg border border-border/80 bg-background/60 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Stages 1–4 · Content, Digest &amp; YouTube Meta Pipeline
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Pull Transcript first to unlock Chapters &amp; Deep Analysis Digest, then push back to YouTube.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => void handleFullPipeline()}
                  className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                >
                  {busy === 'full_pipeline' ? 'Running Pipeline…' : 'Run Full Pipeline (1 → 4)'}
                </button>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {/* Stage 1 */}
                <div className="rounded-lg border border-border bg-card p-2.5 flex flex-col justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold">1. Transcript</div>
                    <div className="text-[11px] text-muted-foreground">
                      {hasTranscript ? 'Captions attached & indexed.' : 'Required to unlock Stages 2–3.'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void handlePullTranscript(hasTranscript)}
                    className="w-full rounded-md border border-border bg-secondary px-2.5 py-1.5 text-xs font-semibold text-secondary-foreground hover:opacity-90 disabled:opacity-50"
                  >
                    {busy === 'pull_transcript'
                      ? 'Pulling…'
                      : hasTranscript
                        ? 'Re-Pull Transcript'
                        : 'Pull Transcript'}
                  </button>
                </div>

                {/* Stage 2 */}
                <div
                  className={`rounded-lg border border-border bg-card p-2.5 flex flex-col justify-between gap-2 ${
                    !hasTranscript ? 'opacity-50' : ''
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold">2. Description &amp; Chapters</div>
                    <div className="text-[11px] text-muted-foreground">
                      Updates Post overview, 00:00 chapters &amp; SEO meta.
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy !== null || !hasTranscript}
                    onClick={() => void handleUpdateDescription()}
                    className="w-full rounded-md border border-border bg-secondary px-2.5 py-1.5 text-xs font-semibold text-secondary-foreground hover:opacity-90 disabled:opacity-50"
                  >
                    {busy === 'update_description' ? 'Updating…' : 'Update Description'}
                  </button>
                </div>

                {/* Stage 3 */}
                <div
                  className={`rounded-lg border border-border bg-card p-2.5 flex flex-col justify-between gap-2 ${
                    !hasTranscript ? 'opacity-50' : ''
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold">3. Digest / Deep Analysis</div>
                    <select
                      value={digestPreset}
                      onChange={(e) => setDigestPreset(e.target.value as DigestPreset)}
                      disabled={busy !== null || !hasTranscript}
                      className="w-full rounded-md border border-input bg-background px-2 py-1 text-[11px] text-foreground"
                    >
                      {DIGEST_TEMPLATES.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    disabled={busy !== null || !hasTranscript}
                    onClick={() => void handleRunDigest()}
                    className="w-full rounded-md border border-border bg-secondary px-2.5 py-1.5 text-xs font-semibold text-secondary-foreground hover:opacity-90 disabled:opacity-50"
                  >
                    {busy === 'run_digest' ? 'Building Digest…' : 'Run Digest Builder'}
                  </button>
                </div>

                {/* Stage 4 */}
                <div className="rounded-lg border border-border bg-card p-2.5 flex flex-col justify-between gap-2">
                  <div className="space-y-1">
                    <div className="text-xs font-semibold">4. Push Back to YouTube</div>
                    <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeDigestInPush}
                        disabled={!hasDigest}
                        onChange={(e) => setIncludeDigestInPush(e.target.checked)}
                        className="rounded border-border"
                      />
                      Include Full Digest + Chapters
                    </label>
                    <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={forceOverwriteDesc}
                        onChange={(e) => setForceOverwriteDesc(e.target.checked)}
                        className="rounded border-border"
                      />
                      Overwrite existing chapters
                    </label>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void handlePushDescription()}
                      className="w-full rounded-md border border-border bg-secondary px-2.5 py-1 text-xs font-semibold text-secondary-foreground hover:opacity-90 disabled:opacity-50"
                    >
                      {busy === 'push_description'
                        ? 'Pushing…'
                        : includeDigestInPush
                          ? 'Push Digest + Chapters'
                          : 'Push Short + Chapters'}
                    </button>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => void handleLocalize()}
                      className="w-full rounded-md border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-xs font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
                    >
                      {busy === 'localize_one' ? 'Translating 20…' : 'Push 20-Lang Auto-Dub'}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* VIDEO TITLE EDITOR (directly above Thumbnail Enhancer) */}
            <div className="rounded-lg border border-border/80 bg-background/60 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Video Title (Post &amp; YouTube)
                </div>
                <span className="text-[11px] text-muted-foreground">
                  {videoTitle.length}/100 chars
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={videoTitle}
                  onChange={(e) => setVideoTitle(e.target.value)}
                  maxLength={100}
                  placeholder="Enter YouTube & Post video title…"
                  className="min-w-[260px] flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground"
                />
                <button
                  type="button"
                  disabled={busy !== null || !videoTitle.trim()}
                  onClick={() => setHeadline(videoTitle.trim().slice(0, 60).toUpperCase())}
                  className="rounded-lg border border-border bg-secondary px-3 py-2 text-xs font-medium text-secondary-foreground hover:opacity-90 disabled:opacity-50"
                  title="Copy this title into the Thumbnail Headline box below"
                >
                  Copy to Thumbnail
                </button>
                <button
                  type="button"
                  disabled={busy !== null || !videoTitle.trim()}
                  onClick={() => void handleUpdateTitle()}
                  className="rounded-lg bg-primary px-3.5 py-2 text-xs font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50"
                >
                  {busy === 'update_title' ? 'Updating Title…' : 'Update Title (Post + YouTube)'}
                </button>
              </div>
              {suggestedTitle && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs">
                  <span className="text-emerald-300">
                    <strong>Digest Suggested Title:</strong> {suggestedTitle}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setVideoTitle(suggestedTitle)
                        setHeadline(suggestedTitle.slice(0, 60).toUpperCase())
                      }}
                      className="rounded bg-emerald-600 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
                    >
                      Use Suggested Title
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* STAGE 5: Thumbnail Enhancer */}
            <div className="rounded-lg border border-border/80 bg-background/60 p-3.5 space-y-3.5">
              <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Stage 5 · YouTube Thumbnail Enhancer (1280×720)
              </div>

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
                  Mood / Radio Pill (Editable — appears beside Date Pill)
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
                    disabled={busy !== null}
                    onClick={() => void handleThumbnail('preview')}
                    className="rounded-lg border border-border bg-secondary px-3.5 py-1.5 text-xs font-semibold text-secondary-foreground transition hover:opacity-90 disabled:opacity-50"
                  >
                    {busy === 'preview' ? 'Rendering…' : 'Preview 1280×720'}
                  </button>
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => void handleThumbnail('apply_one')}
                    className="rounded-lg bg-amber-500 px-4 py-1.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
                  >
                    {busy === 'apply_one' ? 'Pushing to YouTube…' : 'Push Thumbnail to YouTube'}
                  </button>
                </div>
              </div>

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

            {statusMsg && (
              <div
                className={`rounded-lg px-3.5 py-2.5 text-xs font-medium ${
                  statusMsg.kind === 'ok'
                    ? 'bg-emerald-500/15 text-emerald-400'
                    : 'bg-destructive/15 text-destructive'
                }`}
              >
                {statusMsg.text}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
