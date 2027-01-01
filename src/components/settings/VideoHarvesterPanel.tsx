'use client'

import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  Check,
  ExternalLink,
  Loader2,
  Play,
  Plus,
  Radio,
  Save,
  Sparkles,
  ThumbsUp,
  X,
  Youtube,
} from 'lucide-react'
import type {
  AiFilterSuggestion,
  HarvesterAuditReceipt,
  HarvesterConfig,
  HarvesterProfileSummary,
  HarvesterSourceMode,
} from '@/lib/youtube/videoHarvester'

export interface VideoHarvesterPanelProps {
  tenantId: number
  initialProfileId?: string
  refreshSignal?: number
  onHarvestComplete?: (receipt: HarvesterAuditReceipt) => void
}

export function VideoHarvesterPanel({
  tenantId,
  initialProfileId,
  refreshSignal = 0,
  onHarvestComplete,
}: VideoHarvesterPanelProps) {
  const [research,setResearch]=useState<{total:number;checked:string}|null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [running, setRunning] = useState(false)
  const [buildingFilter, setBuildingFilter] = useState(false)
  const [config, setConfig] = useState<HarvesterConfig | null>(null)
  const [profiles, setProfiles] = useState<HarvesterProfileSummary[]>([])
  const [activeProfileId, setActiveProfileId] = useState<string>(initialProfileId || 'default')

  useEffect(() => {
    if (initialProfileId) setActiveProfileId(initialProfileId)
  }, [initialProfileId])

  const [newDigestName, setNewDigestName] = useState('')
  const [creatingDigest, setCreatingDigest] = useState(false)
  const [receipt, setReceipt] = useState<HarvesterAuditReceipt | null>(null)
  const [ytConnected, setYtConnected] = useState(false)
  const [ytChannelTitle, setYtChannelTitle] = useState<string | undefined>(undefined)
  const [ytAccounts, setYtAccounts] = useState<
    Array<{ accountKey: string; connected: boolean; channelTitle?: string; connectedEmail?: string }>
  >([])
  const [suggestion, setSuggestion] = useState<AiFilterSuggestion | null>(null)
  const [statusBanner, setStatusBanner] = useState<{ kind: 'ok' | 'err' | 'info'; text: string } | null>(null)
  const [subsOpen, setSubsOpen] = useState(false)
  const [subsLoading, setSubsLoading] = useState(false)
  const [subs, setSubs] = useState<Array<{ channelId: string; title: string; thumbnailUrl?: string | null }>>([])
  const [newChannelInput, setNewChannelInput] = useState('')
  const [addingChannel, setAddingChannel] = useState(false)
  const [newExcludeInput, setNewExcludeInput] = useState('')
  const [newQueryInput, setNewQueryInput] = useState('')

  const loadConfig = useCallback(
    async (profileIdParam?: string) => {
      const pid = profileIdParam || activeProfileId || 'default'
      setLoading(true)
      try {
        const res = await fetch(
          `/api/harvester-ops/config?tenantId=${tenantId}&profileId=${encodeURIComponent(pid)}`,
          {
            headers: { Accept: 'application/json' },
          },
        )
        if (!res.ok) return
        const data = (await res.json()) as {
          config?: HarvesterConfig
          profiles?: HarvesterProfileSummary[]
          research?: {total:number;checked:string}|null
          lastReceipt?: HarvesterAuditReceipt | null
          youtube?: { connected?: boolean; channelTitle?: string }
          youtubeAccounts?: Array<{
            accountKey: string
            connected: boolean
            channelTitle?: string
            connectedEmail?: string
          }>
        }
        if (data.config) setConfig(data.config)
        if (Array.isArray(data.profiles)) setProfiles(data.profiles)
        if (Array.isArray(data.youtubeAccounts)) setYtAccounts(data.youtubeAccounts)
        setResearch(data.research??null)
        setReceipt(data.lastReceipt ?? null)
        setYtConnected(Boolean(data.youtube?.connected))
        setYtChannelTitle(data.youtube?.channelTitle)
      } finally {
        setLoading(false)
      }
    },
    [tenantId, activeProfileId],
  )

  useEffect(() => {
    void loadConfig(activeProfileId)
  }, [loadConfig, activeProfileId, refreshSignal])

  const persistConfig = async (cfg: HarvesterConfig, quiet = false): Promise<boolean> => {
    const res = await fetch('/api/harvester-ops/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantId, profileId: activeProfileId, ...cfg }),
    })
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean
      config?: HarvesterConfig
      profiles?: HarvesterProfileSummary[]
      error?: string
    }
    if (!res.ok || !data.ok) {
      setStatusBanner({ kind: 'err', text: data.error || 'Failed to save harvester settings.' })
      return false
    }
    if (data.config) setConfig(data.config)
    if (Array.isArray(data.profiles)) setProfiles(data.profiles)
    if (!quiet) {
      setStatusBanner({
        kind: 'ok',
        text: `Saved "${data.config?.profileName || activeProfileId}" (${data.config?.sourceMode === 'liked' ? 'Liked Videos mode' : 'Tracked Channels mode'}).`,
      })
    }
    return true
  }

  const handleSave = async () => {
    if (!config) return
    setSaving(true)
    setStatusBanner(null)
    try {
      await persistConfig(config, false)
    } finally {
      setSaving(false)
    }
  }

  const handleRunNow = async (runOpts?: { fullSweep?: boolean; lookbackHours?: number }) => {
    if (!config) return
    const isFull7d = Boolean(runOpts?.fullSweep)
    setRunning(true)
    setStatusBanner({
      kind: 'info',
      text: isFull7d
        ? 'Sweeping the full 7-day chronological window across all feeds (skipping already-synced & hidden videos)…'
        : (config.sourceMode === 'liked' || config.includeLikedVideos)
          ? 'Scanning your Liked Videos across all YouTube channels, filtering against your Inclusion Heuristic, extracting transcripts, and framing highlights…'
          : 'Polling tracked channels & topic queries, extracting transcripts, and framing Daily Digest highlights…',
    })
    try {
      // Always auto-save current UI settings first so what you see on screen is what runs
      const savedOk = await persistConfig(config, true)
      if (!savedOk) return

      const res = await fetch('/api/harvester-ops/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId,
          profileId: activeProfileId,
          ...(isFull7d ? { fullSweep: true, lookbackHours: runOpts?.lookbackHours ?? 168 } : {}),
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        receipt?: HarvesterAuditReceipt
        error?: string
      }
      if (data.receipt) {
        setReceipt(data.receipt)
        setStatusBanner({
          kind: data.receipt.status === 'FAILED' ? 'err' : 'ok',
          text: `Harvest ${data.receipt.status}: ${data.receipt.summary}`,
        })
        onHarvestComplete?.(data.receipt)
      } else {
        setStatusBanner({
          kind: 'err',
          text: data.error || `Harvest run failed (HTTP ${res.status}).`,
        })
      }
    } catch (err) {
      setStatusBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Network error running harvest.',
      })
    } finally {
      setRunning(false)
    }
  }

  const handleCreateDigest = async () => {
    const name = newDigestName.trim()
    if (!name) return
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
    if (!slug) return
    setCreatingDigest(true)
    try {
      const res = await fetch('/api/harvester-ops/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId,
          profileId: slug,
          profileName: name,
          enabled: false,
          sourceMode: 'liked',
          includeLikedVideos: true,
          precisCategoryName: name,
          channels: [],
          searchQueries: [],
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        config?: HarvesterConfig
        profiles?: HarvesterProfileSummary[]
      }
      if (res.ok && data.ok) {
        if (Array.isArray(data.profiles)) setProfiles(data.profiles)
        setActiveProfileId(slug)
        if (data.config) setConfig(data.config)
        setNewDigestName('')
        setStatusBanner({
          kind: 'ok',
          text: `Created new Daily Digest "${name}". Tailor its Inclusion Heuristic below and click Save Config.`,
        })
      }
    } finally {
      setCreatingDigest(false)
    }
  }

  const setSourceMode = (mode: HarvesterSourceMode) => {
    if (!config) return
    setConfig({
      ...config,
      sourceMode: mode,
      includeLikedVideos: mode === 'liked',
    })
  }

  const handleBuildAiFilter = async () => {
    if (!config) return
    setBuildingFilter(true)
    setStatusBanner(null)
    try {
      const res = await fetch('/api/harvester-ops/ai-filter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId, brief: config.editorialBrief }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        suggestion?: AiFilterSuggestion
      }
      if (data.ok && data.suggestion) {
        setSuggestion(data.suggestion)
      }
    } finally {
      setBuildingFilter(false)
    }
  }

  const applySuggestion = () => {
    if (!config || !suggestion) return
    const isLiked = config.sourceMode === 'liked' || Boolean(config.includeLikedVideos)
    setConfig({
      ...config,
      ...(isLiked ? {} : { searchQueries: suggestion.searchQueries }),
      excludeKeywords: suggestion.excludeKeywords,
    })
    setSuggestion(null)
    setStatusBanner({
      kind: 'ok',
      text: isLiked
        ? 'Applied LEO exclusion keywords — click Save Config to persist.'
        : 'Applied LEO search queries & exclusion keywords — click Save Config to persist.',
    })
  }

  const handleLoadSubscriptions = async () => {
    setSubsOpen((prev) => !prev)
    if (subs.length > 0) return
    setSubsLoading(true)
    try {
      const res = await fetch(`/api/harvester-ops/subscriptions?tenantId=${tenantId}`, {
        headers: { Accept: 'application/json' },
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        subscriptions?: Array<{ channelId: string; title: string; thumbnailUrl?: string | null }>
        reason?: string
      }
      if (data.ok && Array.isArray(data.subscriptions)) {
        setSubs(data.subscriptions)
      } else {
        setStatusBanner({
          kind: 'err',
          text: data.reason || 'Connect YouTube OAuth first to load subscriptions.',
        })
      }
    } finally {
      setSubsLoading(false)
    }
  }

  const toggleSubChannel = (sub: { channelId: string; title: string }) => {
    if (!config) return
    const exists = config.channels.some((c) => c.channelId === sub.channelId)
    const nextChannels = exists
      ? config.channels.filter((c) => c.channelId !== sub.channelId)
      : [...config.channels, { channelId: sub.channelId, title: sub.title, category: config.defaultCategory }]
    setConfig({ ...config, channels: nextChannels })
  }

  const removeChannel = (channelId: string) => {
    if (!config) return
    setConfig({
      ...config,
      channels: config.channels.filter((c) => c.channelId !== channelId),
    })
  }

  const handleAddExternalChannel = async () => {
    if (!config || !newChannelInput.trim()) return
    setAddingChannel(true)
    setStatusBanner(null)
    try {
      const raw = newChannelInput.trim()
      let channelId = raw
      let title = raw
      if (!/^UC[a-zA-Z0-9_-]{20,}$/.test(raw)) {
        const pvRes = await fetch('/api/portal-ops/youtube-preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: raw }),
        })
        const pv = (await pvRes.json().catch(() => ({}))) as {
          ok?: boolean
          channel?: { channelId?: string; name?: string; title?: string }
          error?: string
        }
        if (!pvRes.ok || !pv.channel?.channelId) {
          setStatusBanner({
            kind: 'err',
            text: pv.error || 'Could not resolve that YouTube @handle or URL.',
          })
          return
        }
        channelId = pv.channel.channelId
        title = pv.channel.name || pv.channel.title || raw
      }
      if (!config.channels.some((c) => c.channelId === channelId)) {
        setConfig({
          ...config,
          channels: [...config.channels, { channelId, title, category: config.defaultCategory }],
        })
      }
      setNewChannelInput('')
      setStatusBanner({ kind: 'ok', text: `Added ${title} — click Save Config to persist.` })
    } finally {
      setAddingChannel(false)
    }
  }

  const addExcludeKeyword = () => {
    if (!config || !newExcludeInput.trim()) return
    const kw = newExcludeInput.trim().toLowerCase()
    if (!config.excludeKeywords.includes(kw)) {
      setConfig({ ...config, excludeKeywords: [...config.excludeKeywords, kw] })
    }
    setNewExcludeInput('')
  }

  const removeExcludeKeyword = (kw: string) => {
    if (!config) return
    setConfig({
      ...config,
      excludeKeywords: config.excludeKeywords.filter((k) => k !== kw),
    })
  }

  const addSearchQuery = () => {
    if (!config || !newQueryInput.trim()) return
    const q = newQueryInput.trim()
    if (!config.searchQueries.includes(q)) {
      setConfig({ ...config, searchQueries: [...config.searchQueries, q] })
    }
    setNewQueryInput('')
  }

  const removeSearchQuery = (q: string) => {
    if (!config) return
    setConfig({
      ...config,
      searchQueries: config.searchQueries.filter((item) => item !== q),
    })
  }

  if (loading || !config) {
    return (
      <section className="rounded-lg border border-border bg-card p-6">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading Daily Video Harvester configuration...
        </div>
      </section>
    )
  }

  const isLikedMode = config.sourceMode === 'liked' || Boolean(config.includeLikedVideos)
  const playlistEntries = Object.entries(config.categoryPlaylists || {})

  return (
    <section className="rounded-lg border border-border bg-card p-5 space-y-5">
      {tenantId===46 && research && <div className="text-sm">Private research archive · {research.total} likes · {research.checked?'Last import '+new Date(research.checked).toLocaleString():'Awaiting import'} <a className="underline" href="/api/guardian/research">Open public research brief</a></div>}
      {/* Header + Immediate Action Buttons */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-primary" />
            <h3 className="text-base font-semibold text-foreground">
              Daily Video Harvester &amp; Digests
            </h3>
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-500">
              Read-Only Curated Feed
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Imports third-party videos into Posts with AI transcripts, timestamped clip highlights, and a Daily Digest.
            (Never writes back to external videos — own-channel write-back lives on <strong>YouTube Channel Poller</strong>.)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleRunNow()}
            disabled={running || saving}
            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-50"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            {running ? 'Harvesting Now…' : 'Save & Run Harvest Now'}
          </button>
          <button
            type="button"
            onClick={() => void handleRunNow({ fullSweep: true, lookbackHours: 168 })}
            disabled={running || saving}
            title="Sync all un-imported videos from the last 7 days in chronological descending order (skips hidden/dismissed videos)"
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-600 dark:text-amber-300 transition hover:bg-amber-500/25 disabled:opacity-50"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Sweep Full 7 Days
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving || running}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Config
          </button>
        </div>
      </div>

      {/* ABOVE-THE-FOLD LIVE PROGRESS & STATUS BANNER */}
      {statusBanner && (
        <div
          className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs ${
            statusBanner.kind === 'err'
              ? 'border-destructive/40 bg-destructive/10 text-destructive'
              : statusBanner.kind === 'info'
                ? 'border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-300'
                : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {running && <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" />}
          <div className="font-medium leading-relaxed">{statusBanner.text}</div>
        </div>
      )}

      {/* ABOVE-THE-FOLD LATEST RUN RECEIPT */}
      {receipt && (
        <div className="rounded-lg border border-border bg-muted/25 px-3.5 py-2.5 text-xs space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                  receipt.status === 'SUCCESS'
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : receipt.status === 'PARTIAL'
                      ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                      : 'bg-destructive/15 text-destructive'
                }`}
              >
                {receipt.status}
              </span>
              <span className="font-semibold text-foreground">
                Last Harvest: {new Date(receipt.runAt).toLocaleString()}
              </span>
            </div>
            {receipt.precisPostSlug && (
              <Link
                href={`/posts/${receipt.precisPostSlug}`}
                target="_blank"
                className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
              >
                Open Daily Digest <ExternalLink className="h-3 w-3" />
              </Link>
            )}
          </div>
          <p className="text-muted-foreground">{receipt.summary}</p>
          {receipt.errors && receipt.errors.length > 0 && (
            <div className="rounded bg-destructive/10 px-2.5 py-1.5 font-mono text-[11px] text-destructive">
              {receipt.errors.slice(0, 3).join(' · ')}
            </div>
          )}
        </div>
      )}

      {/* Multi-Digest Instance Tabs */}
      <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(profiles.length > 0
              ? profiles
              : [
                  {
                    profileId: 'default',
                    profileName: config.profileName || 'Primary Daily Digest',
                    enabled: config.enabled,
                    precisCategoryName: config.precisCategoryName,
                  },
                ]
            ).map((p) => (
              <button
                key={p.profileId}
                type="button"
                onClick={() => setActiveProfileId(p.profileId)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  activeProfileId === p.profileId
                    ? 'bg-primary text-primary-foreground'
                    : 'border border-border bg-background text-muted-foreground hover:text-foreground'
                }`}
              >
                {p.profileName} {p.enabled ? '●' : '○'}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={newDigestName}
              onChange={(e) => setNewDigestName(e.target.value)}
              placeholder="New digest (e.g. Paranormal, Old World)"
              className="h-7 w-52 rounded-md border border-border bg-background px-2 text-xs text-foreground"
            />
            <button
              type="button"
              disabled={creatingDigest || !newDigestName.trim()}
              onClick={() => void handleCreateDigest()}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
            >
              <Plus className="h-3 w-3" /> Add Digest
            </button>
          </div>
        </div>
      </div>

      {/* STEP 1: EXCLUSIVE SOURCE MODE SELECTOR */}
      <div className="space-y-2.5">
        <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          1. Feed Source Mode
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setSourceMode('liked')}
            className={`flex flex-col items-start gap-1 rounded-lg border p-3.5 text-left transition ${
              isLikedMode
                ? 'border-primary bg-primary/10 ring-1 ring-primary/40'
                : 'border-border bg-muted/20 hover:bg-muted/40'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-bold text-foreground">
              <ThumbsUp className={`h-4 w-4 ${isLikedMode ? 'text-primary' : 'text-muted-foreground'}`} />
              <span>Curated Liked Videos (All YouTube)</span>
              {isLikedMode && (
                <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] text-primary-foreground">
                  ACTIVE
                </span>
              )}
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Evaluates videos you click <strong>Like</strong> on across <em>any</em> YouTube channel — no channel allowlist required — and keeps only those matching your Inclusion Heuristic below.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setSourceMode('channels')}
            className={`flex flex-col items-start gap-1 rounded-lg border p-3.5 text-left transition ${
              !isLikedMode
                ? 'border-primary bg-primary/10 ring-1 ring-primary/40'
                : 'border-border bg-muted/20 hover:bg-muted/40'
            }`}
          >
            <div className="flex items-center gap-2 text-xs font-bold text-foreground">
              <Youtube className={`h-4 w-4 ${!isLikedMode ? 'text-primary' : 'text-muted-foreground'}`} />
              <span>Tracked Channels &amp; Topic Search</span>
              {!isLikedMode && (
                <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] text-primary-foreground">
                  ACTIVE
                </span>
              )}
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Polls a specific list of subscribed/external YouTube channels and search queries on a rolling lookback window.
            </p>
          </button>
        </div>

        {/* Liked Videos Account Selector (shown prominently in Liked Mode) */}
        {isLikedMode && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-foreground">Liked Videos YouTube Account:</span>
              <select
                value={config.sourceAccountKey || 'default'}
                onChange={(e) => setConfig({ ...config, sourceAccountKey: e.target.value })}
                className="h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground"
              >
                {(ytAccounts.length > 0
                  ? ytAccounts
                  : [{ accountKey: 'default', connected: ytConnected, channelTitle: ytChannelTitle }]
                ).map((acc) => (
                  <option key={acc.accountKey} value={acc.accountKey}>
                    {acc.accountKey === 'default' ? 'Connected Account' : acc.accountKey}
                    {acc.connected
                      ? ` — ${acc.channelTitle || acc.connectedEmail || 'Authorized'}`
                      : ' (Not connected)'}
                  </option>
                ))}
              </select>
            </div>
            <a
              href={`/api/auth/google?youtube=1&tenantId=${encodeURIComponent(String(tenantId))}&accountKey=personal-liked&redirect=${encodeURIComponent('/dashboard/admin/jobs')}`}
              className="text-[11px] font-medium text-primary hover:underline"
              title="Link an additional personal YouTube account without replacing the portal's primary channel"
            >
              + Link separate personal YouTube account
            </a>
          </div>
        )}
      </div>

      {/* STEP 2: INCLUSION HEURISTIC & EXCLUSION KEYWORDS */}
      <div className="space-y-2.5 rounded-lg border border-border bg-muted/15 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <label className="text-xs font-semibold text-foreground">
              2. {isLikedMode ? 'Inclusion Heuristic (What to Include & Filter Out)' : 'Editorial Framing Brief'}
            </label>
            <p className="text-[11px] text-muted-foreground">
              {isLikedMode
                ? 'You can watch & like 200 videos/day across any topic — Gemini evaluates each Liked video against this heuristic so ONLY on-topic videos enter this portal.'
                : 'Guides AI clip framing, timestamp highlights, and topic filter suggestions.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleBuildAiFilter()}
            disabled={buildingFilter}
            className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-[11px] font-semibold text-primary transition hover:bg-primary/20 disabled:opacity-50"
          >
            {buildingFilter ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Sparkles className="h-3 w-3" />
            )}
            Suggest Exclusions with LEO
          </button>
        </div>

        <textarea
          rows={3}
          value={config.editorialBrief}
          onChange={(e) => setConfig({ ...config, editorialBrief: e.target.value })}
          placeholder="Describe which videos belong in this digest (e.g., UAP sightings, radar/pilot testimony, paranormal & high strangeness, disclosure hearings) and what to ignore (routine news, music, gaming, comedy, sports)."
          className="w-full rounded-md border border-border bg-background p-2.5 text-xs text-foreground leading-relaxed"
        />

        {suggestion && (
          <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-primary">
                LEO Filter Proposal ({suggestion.generator})
              </span>
              <button
                type="button"
                onClick={applySuggestion}
                className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground"
              >
                <Check className="h-3 w-3" />
                Apply Proposal
              </button>
            </div>
            <p className="text-muted-foreground">{suggestion.rationale}</p>
            {!isLikedMode && (
              <div>
                <strong>Search Queries:</strong> {suggestion.searchQueries.join(' · ')}
              </div>
            )}
            <div>
              <strong>Exclude Keywords:</strong> {suggestion.excludeKeywords.join(', ')}
            </div>
          </div>
        )}

        {/* Hard Exclude Keywords */}
        <div className="space-y-1.5 pt-1 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-foreground">
              Hard Exclude Keywords ({config.excludeKeywords.length})
            </span>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={newExcludeInput}
                onChange={(e) => setNewExcludeInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addExcludeKeyword()
                  }
                }}
                placeholder="Add negative keyword…"
                className="h-7 w-44 rounded-md border border-border bg-background px-2 text-[11px] text-foreground"
              />
              <button
                type="button"
                onClick={addExcludeKeyword}
                disabled={!newExcludeInput.trim()}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-semibold hover:bg-muted disabled:opacity-50"
              >
                <Plus className="h-3 w-3" /> Add
              </button>
            </div>
          </div>
          {config.excludeKeywords.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {config.excludeKeywords.map((kw) => (
                <span
                  key={kw}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px]"
                >
                  <span>{kw}</span>
                  <button
                    type="button"
                    onClick={() => removeExcludeKeyword(kw)}
                    className="text-muted-foreground hover:text-destructive"
                    aria-label={`Remove ${kw}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* STEP 3: TRACKED CHANNELS & SEARCH QUERIES — ONLY SHOWN IN CHANNELS MODE */}
      {!isLikedMode && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
          <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-foreground">
                Tracked Channels ({config.channels.length})
              </span>
              <button
                type="button"
                onClick={() => void handleLoadSubscriptions()}
                className="inline-flex items-center gap-1 rounded-full border border-red-500/30 bg-red-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-red-600 dark:text-red-300 hover:bg-red-500/20"
              >
                <Youtube className="h-3 w-3" />
                {subsOpen ? 'Hide Subscriptions' : 'Pick from Subscriptions'}
              </button>
            </div>

            {subsOpen && (
              <div className="rounded-md border border-border bg-background p-2 max-h-44 overflow-y-auto space-y-1">
                {subsLoading ? (
                  <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground p-1">
                    <Loader2 className="h-3 w-3 animate-spin" /> Loading subscribed channels...
                  </div>
                ) : subs.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground p-1">
                    No subscriptions loaded (verify YouTube OAuth connection).
                  </p>
                ) : (
                  subs.map((sub) => {
                    const checked = config.channels.some((c) => c.channelId === sub.channelId)
                    return (
                      <label
                        key={sub.channelId}
                        className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-muted/50 cursor-pointer text-[11px]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSubChannel(sub)}
                          className="rounded border-border"
                        />
                        <span className="truncate font-medium text-foreground">{sub.title}</span>
                      </label>
                    )
                  })
                )}
              </div>
            )}

            <div className="flex gap-1.5">
              <input
                type="text"
                value={newChannelInput}
                onChange={(e) => setNewChannelInput(e.target.value)}
                placeholder="@handle, channel URL, or UC... ID"
                className="h-7 flex-1 rounded-md border border-border bg-background px-2 text-[11px] text-foreground"
              />
              <button
                type="button"
                onClick={() => void handleAddExternalChannel()}
                disabled={addingChannel || !newChannelInput.trim()}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-semibold hover:bg-muted disabled:opacity-50"
              >
                {addingChannel ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
                Add
              </button>
            </div>

            {config.channels.length === 0 ? (
              <p className="text-muted-foreground">No channels configured yet.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {config.channels.map((ch) => (
                  <span
                    key={ch.channelId}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px]"
                  >
                    <span>{ch.title || ch.channelId}</span>
                    <button
                      type="button"
                      onClick={() => removeChannel(ch.channelId)}
                      aria-label={`Remove ${ch.title || ch.channelId}`}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2.5">
            <span className="font-semibold text-foreground">
              Topic Search Queries ({config.searchQueries.length})
            </span>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={newQueryInput}
                onChange={(e) => setNewQueryInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addSearchQuery()
                  }
                }}
                placeholder="e.g. UAP disclosure hearing"
                className="h-7 flex-1 rounded-md border border-border bg-background px-2 text-[11px] text-foreground"
              />
              <button
                type="button"
                onClick={addSearchQuery}
                disabled={!newQueryInput.trim()}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 text-[11px] font-semibold hover:bg-muted disabled:opacity-50"
              >
                <Plus className="h-3 w-3" /> Add
              </button>
            </div>
            {config.searchQueries.length === 0 ? (
              <p className="text-muted-foreground">No topic search queries configured (channel RSS only).</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {config.searchQueries.map((q) => (
                  <span
                    key={q}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-[11px]"
                  >
                    <span>{q}</span>
                    <button
                      type="button"
                      onClick={() => removeSearchQuery(q)}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* STEP 4: PUBLISHING & OUTPUT CAPS */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className="flex items-center gap-2.5 text-xs font-medium text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
            className="rounded border-border"
          />
          Enable Daily Automated Run
        </label>
        <label className="flex items-center gap-2.5 text-xs font-medium text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={config.generateDailyPrecis}
            onChange={(e) => setConfig({ ...config, generateDailyPrecis: e.target.checked })}
            className="rounded border-border"
          />
          Publish Daily Digest Post
        </label>
        <label className="flex items-center gap-2.5 text-xs font-medium text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={config.autoManagePlaylists}
            onChange={(e) => setConfig({ ...config, autoManagePlaylists: e.target.checked })}
            className="rounded border-border"
          />
          Sync Unlisted Category Playlists
        </label>

        <label className="space-y-1 text-xs">
          <span className="font-medium text-muted-foreground">Max New Videos / Run (1–100)</span>
          <input
            type="number"
            min={1}
            max={100}
            value={config.maxVideosPerRun}
            onChange={(e) =>
              setConfig({
                ...config,
                maxVideosPerRun: Math.max(1, Math.min(100, Number(e.target.value) || 25)),
              })
            }
            className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
          />
        </label>

        {isLikedMode && (
          <>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-muted-foreground">Liked Window (Days, 1–30)</span>
              <input
                type="number"
                min={1}
                max={30}
                value={config.likedLookbackDays ?? 7}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    likedLookbackDays: Math.max(1, Math.min(30, Number(e.target.value) || 7)),
                  })
                }
                className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-muted-foreground">Liked Scan Depth (50–600)</span>
              <input
                type="number"
                min={50}
                max={600}
                step={50}
                value={config.likedScanDepth ?? 350}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    likedScanDepth: Math.max(50, Math.min(600, Number(e.target.value) || 350)),
                  })
                }
                className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
              />
            </label>
          </>
        )}

        <label className="space-y-1 text-xs">
          <span className="font-medium text-muted-foreground">Digest Category Name</span>
          <input
            type="text"
            value={config.precisCategoryName || ''}
            onChange={(e) => setConfig({ ...config, precisCategoryName: e.target.value })}
            placeholder="Daily Digest"
            className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
          />
        </label>

        {!isLikedMode && (
          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">Fair-Share Cap / Channel (1–5)</span>
            <input
              type="number"
              min={1}
              max={5}
              value={config.maxPerChannelPerRun}
              onChange={(e) =>
                setConfig({
                  ...config,
                  maxPerChannelPerRun: Math.max(1, Math.min(5, Number(e.target.value) || 1)),
                })
              }
              className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
            />
          </label>
        )}
      </div>

      {config.autoManagePlaylists && playlistEntries.length > 0 && (
        <div className="rounded-lg border border-border bg-muted/20 p-3 text-xs">
          <div className="font-semibold text-foreground mb-1">
            Managed Unlisted Playlists ({playlistEntries.length})
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-muted-foreground">
            {playlistEntries.map(([cat, plId]) => (
              <li key={cat}>
                <span className="font-sans font-medium text-foreground">{cat}:</span> {plId}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
