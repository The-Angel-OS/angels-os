'use client'

import React, { useCallback, useEffect, useState } from 'react'
import { Check, Loader2, Play, Plus, Radio, Save, Sparkles, X, Youtube } from 'lucide-react'
import type {
  AiFilterSuggestion,
  HarvesterAuditReceipt,
  HarvesterConfig,
  HarvesterProfileSummary,
} from '@/lib/youtube/videoHarvester'

export interface VideoHarvesterPanelProps {
  tenantId: number
  initialProfileId?: string
}

export const VideoHarvesterPanel: React.FC<VideoHarvesterPanelProps> = ({
  tenantId,
  initialProfileId,
}) => {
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
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [subsOpen, setSubsOpen] = useState(false)
  const [subsLoading, setSubsLoading] = useState(false)
  const [subs, setSubs] = useState<Array<{ channelId: string; title: string; thumbnailUrl?: string | null }>>([])
  const [newChannelInput, setNewChannelInput] = useState('')
  const [addingChannel, setAddingChannel] = useState(false)

  const loadConfig = useCallback(async (profileIdParam?: string) => {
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
      setReceipt(data.lastReceipt ?? null)
      setYtConnected(Boolean(data.youtube?.connected))
      setYtChannelTitle(data.youtube?.channelTitle)
    } finally {
      setLoading(false)
    }
  }, [tenantId, activeProfileId])

  useEffect(() => {
    void loadConfig(activeProfileId)
  }, [loadConfig, activeProfileId])

  const handleSave = async () => {
    if (!config) return
    setSaving(true)
    setStatusMsg(null)
    try {
      const res = await fetch('/api/harvester-ops/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId, profileId: activeProfileId, ...config }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        config?: HarvesterConfig
        profiles?: HarvesterProfileSummary[]
        error?: string
      }
      if (!res.ok || !data.ok) {
        setStatusMsg(data.error || 'Failed to save harvester settings.')
        return
      }
      if (data.config) setConfig(data.config)
      if (Array.isArray(data.profiles)) setProfiles(data.profiles)
      setStatusMsg(`Saved Daily Digest "${data.config?.profileName || activeProfileId}".`)
    } finally {
      setSaving(false)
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
        setStatusMsg(`Created new Daily Digest "${name}". Configure its sources and click Save Config.`)
      }
    } finally {
      setCreatingDigest(false)
    }
  }

  const handleBuildAiFilter = async () => {
    if (!config) return
    setBuildingFilter(true)
    setStatusMsg(null)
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
    setConfig({
      ...config,
      searchQueries: suggestion.searchQueries,
      excludeKeywords: suggestion.excludeKeywords,
    })
    setSuggestion(null)
    setStatusMsg('Applied LEO filter suggestions — click Save Config to persist.')
  }

  const handleLoadSubscriptions = async () => {
    setSubsOpen((prev) => !prev)
    if (subs.length > 0) return
    setSubsLoading(true)
    setStatusMsg(null)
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
        setStatusMsg(data.reason || 'Connect YouTube OAuth first to load subscriptions.')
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
    setStatusMsg(null)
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
          setStatusMsg(pv.error || 'Could not resolve that YouTube @handle or URL.')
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
      setStatusMsg(`Added ${title} — click Save Config to persist.`)
    } finally {
      setAddingChannel(false)
    }
  }

  const handleRunNow = async () => {
    setRunning(true)
    setStatusMsg(null)
    try {
      const res = await fetch('/api/harvester-ops/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId, profileId: activeProfileId }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        receipt?: HarvesterAuditReceipt
        error?: string
      }
      if (data.receipt) {
        setReceipt(data.receipt)
        setStatusMsg(`Harvest finished (${data.receipt.status}): ${data.receipt.summary}`)
      } else {
        setStatusMsg(data.error || 'Harvest run failed.')
      }
    } finally {
      setRunning(false)
    }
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

  const playlistEntries = Object.entries(config.categoryPlaylists || {})

  return (
    <section className="rounded-lg border border-border bg-card p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-primary" />
            <h3 className="text-base font-semibold text-foreground">
              Daily Video Harvester, Unlisted Playlists &amp; Daily Digests
            </h3>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Run multiple named Daily Digests per portal (topics, channels, Liked videos, or a Queue
            playlist), sync Unlisted playlists
            {ytConnected && ytChannelTitle ? ` on ${ytChannelTitle}` : ''}, and optionally write back
            AI titles &amp; branded thumbnail overlays.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRunNow}
            disabled={running}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/50 px-3 py-1.5 text-xs font-semibold text-foreground transition hover:bg-muted disabled:opacity-50"
          >
            {running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            {running ? 'Harvesting...' : 'Run Harvest Now'}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save Config
          </button>
        </div>
      </div>

      {/* Multi-Digest Instance Switcher */}
      <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(profiles.length > 0
              ? profiles
              : [{ profileId: 'default', profileName: config.profileName || 'Primary Daily Digest', enabled: config.enabled, precisCategoryName: config.precisCategoryName }]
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
              placeholder="New digest (e.g. Paranormal, Liked & Queue)"
              className="h-7 w-56 rounded-md border border-border bg-background px-2 text-xs text-foreground"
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

        {/* Liked Videos + Queue Playlist + Per-Item Write-Back Options */}
        <div className="grid gap-2 pt-1 sm:grid-cols-2 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.includeLikedVideos)}
              onChange={(e) => setConfig({ ...config, includeLikedVideos: e.target.checked })}
              className="rounded border-border"
            />
            <span>Include Liked Videos (<code>myRating=like</code>)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.writeBack?.generateThumbnailOverlay)}
              onChange={(e) =>
                setConfig({
                  ...config,
                  writeBack: { ...config.writeBack, generateThumbnailOverlay: e.target.checked },
                })
              }
              className="rounded border-border"
            />
            <span>Write-Back: Apply Thumbnail Overlay &amp; Title</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.writeBack?.generateTitle)}
              onChange={(e) =>
                setConfig({
                  ...config,
                  writeBack: { ...config.writeBack, generateTitle: e.target.checked },
                })
              }
              className="rounded border-border"
            />
            <span>Write-Back: Generate AI Title &amp; Description</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.writeBack?.clearFromQueuePlaylist)}
              onChange={(e) =>
                setConfig({
                  ...config,
                  writeBack: { ...config.writeBack, clearFromQueuePlaylist: e.target.checked },
                })
              }
              className="rounded border-border"
            />
            <span>Write-Back: Clear Processed from Queue Playlist</span>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground whitespace-nowrap">YouTube Source Account:</span>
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
                {acc.accountKey === 'default' ? 'Primary Portal Channel' : acc.accountKey}
                {acc.connected
                  ? ` — ${acc.channelTitle || acc.connectedEmail || 'Connected'}`
                  : ' (Not connected)'}
              </option>
            ))}
          </select>
          <a
            href={`/api/auth/google?youtube=1&tenantId=${encodeURIComponent(String(tenantId))}&accountKey=personal-liked&redirect=${encodeURIComponent('/dashboard/admin/jobs')}`}
            className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-500 hover:bg-amber-500/20"
            title="Link a separate personal YouTube account for Liked Videos without overwriting your portal publishing channel"
          >
            + Link Separate Personal YouTube
          </a>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground whitespace-nowrap">Queue Playlist ID (Watch-Later alt):</span>
          <input
            type="text"
            value={config.queuePlaylistId || ''}
            onChange={(e) => setConfig({ ...config, queuePlaylistId: e.target.value })}
            placeholder="PLxxxxxxxx (private/unlisted Queue playlist)"
            className="h-7 flex-1 rounded-md border border-border bg-background px-2 font-mono text-xs text-foreground"
          />
        </div>
      </div>

      {/* Toggles & Numeric Caps */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className="flex items-center gap-2.5 text-xs font-medium text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
            className="rounded border-border"
          />
          Enable Daily Harvester Cron
        </label>
        <label className="flex items-center gap-2.5 text-xs font-medium text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={config.autoManagePlaylists}
            onChange={(e) => setConfig({ ...config, autoManagePlaylists: e.target.checked })}
            className="rounded border-border"
          />
          Auto-Manage Unlisted Playlists
        </label>
        <label className="flex items-center gap-2.5 text-xs font-medium text-foreground cursor-pointer">
          <input
            type="checkbox"
            checked={config.generateDailyPrecis}
            onChange={(e) => setConfig({ ...config, generateDailyPrecis: e.target.checked })}
            className="rounded border-border"
          />
          Publish Daily Précis Post
        </label>

        <label className="space-y-1 text-xs">
          <span className="font-medium text-muted-foreground">Max Videos / Run (1–15)</span>
          <input
            type="number"
            min={1}
            max={15}
            value={config.maxVideosPerRun}
            onChange={(e) =>
              setConfig({ ...config, maxVideosPerRun: Math.max(1, Math.min(15, Number(e.target.value) || 6)) })
            }
            className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="font-medium text-muted-foreground">Fair-Share Cap / Channel (1–5)</span>
          <input
            type="number"
            min={1}
            max={5}
            value={config.maxPerChannelPerRun}
            onChange={(e) =>
              setConfig({ ...config, maxPerChannelPerRun: Math.max(1, Math.min(5, Number(e.target.value) || 1)) })
            }
            className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="font-medium text-muted-foreground">Max Video Duration (minutes, 0 = no cap)</span>
          <input
            type="number"
            min={0}
            max={600}
            value={config.maxDurationSeconds ? Math.round(config.maxDurationSeconds / 60) : 0}
            onChange={(e) => {
              const mins = Math.max(0, Number(e.target.value) || 0)
              setConfig({ ...config, maxDurationSeconds: mins > 0 ? mins * 60 : null })
            }}
            className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
          />
        </label>
      </div>

      {/* Editorial Brief + Ask LEO Filter Builder */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-semibold text-foreground">
            Editorial Brief (guides LEO clip framing &amp; AI filter suggestions)
          </label>
          <button
            type="button"
            onClick={handleBuildAiFilter}
            disabled={buildingFilter}
            className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 text-[11px] font-semibold text-primary transition hover:bg-primary/20 disabled:opacity-50"
          >
            {buildingFilter ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <Sparkles className="h-3 w-3" />
            )}
            Ask LEO to Build Filter
          </button>
        </div>
        <textarea
          rows={3}
          value={config.editorialBrief}
          onChange={(e) => setConfig({ ...config, editorialBrief: e.target.value })}
          className="w-full rounded-md border border-border bg-background p-2.5 text-xs text-foreground"
        />
      </div>

      {suggestion && (
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-3.5 space-y-2 text-xs">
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
              Apply Queries &amp; Exclusions
            </button>
          </div>
          <p className="text-muted-foreground">{suggestion.rationale}</p>
          <div>
            <strong>Search Queries:</strong> {suggestion.searchQueries.join(' · ')}
          </div>
          <div>
            <strong>Exclude Keywords:</strong> {suggestion.excludeKeywords.join(', ')}
          </div>
        </div>
      )}

      {/* Summary of Configured Channels & Unlisted Playlists */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
        <div className="rounded-lg border border-border bg-muted/20 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-foreground">
              Tracked Channels ({config.channels.length})
            </span>
            <button
              type="button"
              onClick={handleLoadSubscriptions}
              className="inline-flex items-center gap-1 rounded-full border border-red-500/30 bg-red-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-red-600 dark:text-red-300 hover:bg-red-500/20"
            >
              <Youtube className="h-3 w-3" />
              {subsOpen ? 'Hide Subscriptions' : 'Pick from YouTube Subscriptions'}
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
              onClick={handleAddExternalChannel}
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

        <div className="rounded-lg border border-border bg-muted/20 p-3">
          <div className="font-semibold text-foreground mb-1.5">
            Managed Unlisted Playlists ({playlistEntries.length})
          </div>
          {playlistEntries.length === 0 ? (
            <p className="text-muted-foreground">
              Playlists auto-create on the first harvest run when YouTube is connected.
            </p>
          ) : (
            <ul className="space-y-1 font-mono text-[11px] text-muted-foreground">
              {playlistEntries.map(([cat, plId]) => (
                <li key={cat}>
                  <span className="font-sans font-medium text-foreground">{cat}:</span> {plId}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Latest Audit Receipt */}
      {receipt && (
        <div className="rounded-lg border border-border bg-muted/30 px-3.5 py-2.5 text-xs">
          <span className="font-semibold text-foreground">
            Last Run ({receipt.status} · {new Date(receipt.runAt).toLocaleString()}):
          </span>{' '}
          <span className="text-muted-foreground">{receipt.summary}</span>
        </div>
      )}

      {statusMsg && <p className="text-xs font-medium text-primary">{statusMsg}</p>}
    </section>
  )
}
