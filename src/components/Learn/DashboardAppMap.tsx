'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  FlaskConical,
  Layers,
  ScrollText,
  Search,
  Shield,
  Sparkles,
  Terminal,
  Wrench,
  X,
} from 'lucide-react'
import {
  APP_MAP_ENTRIES,
  APP_MAP_SECTIONS,
  APP_MAP_UPDATED_AT,
  APP_MAP_VERSION,
  exportAppMapAsMarkdown,
  filterAppMapEntries,
  type AppMapEntry,
  type AppMapSectionKey,
  type AppMapStatus,
} from '@/lib/learn/appMapManifest'
import { useAuth } from '@/providers/Auth'
import LearnExperience from '@/components/Learn/LearnExperience'

const STATUS_META: Record<
  AppMapStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  live_verified: {
    label: 'Live & Verified',
    badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    dotClass: 'bg-emerald-500',
  },
  wired_untested: {
    label: 'Wired · Needs Live API Test',
    badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40',
    dotClass: 'bg-amber-500',
  },
  partial_gap: {
    label: 'Live · Has Known Gaps',
    badgeClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/40',
    dotClass: 'bg-sky-500',
  },
}

const ROLE_STYLES: Record<string, string> = {
  guest: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-400/30',
  free_member: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-400/30',
  paid_member: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-400/30',
  tenant_admin: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-400/30',
  super_admin: 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-400/30',
}

function ScreenshotSlot({ entry }: { entry: AppMapEntry }) {
  const [imgFailed, setImgFailed] = useState(false)

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-muted/30">
      <div className="flex items-center justify-between border-b border-border bg-muted/50 px-3 py-1.5 text-[11px] font-mono text-muted-foreground">
        <span className="truncate">{entry.route}</span>
        <span className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider">
          <Camera className="h-3 w-3" />
          {imgFailed ? 'Auto-Capture Slot' : 'Page Screenshot'}
        </span>
      </div>
      {!imgFailed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={entry.screenshotPath}
          alt={`${entry.title} page screenshot`}
          onError={() => setImgFailed(true)}
          className="h-56 w-full object-cover object-top bg-background"
        />
      ) : (
        <div className="flex h-44 flex-col items-center justify-center gap-2 px-6 text-center">
          <div className="rounded-lg border border-dashed border-border bg-background/80 px-3 py-1.5 font-mono text-xs text-foreground">
            {entry.screenshotPath}
          </div>
          <p className="max-w-md text-xs text-muted-foreground">
            Screenshot slot wired 1-to-1 to <code className="font-mono">{entry.route}</code>.
            Populated automatically during the Multi-Role Audit capture pass, or click{' '}
            <strong>Open Live Page</strong> above to inspect live.
          </p>
        </div>
      )}
    </div>
  )
}

export default function DashboardAppMap() {
  const { user } = useAuth()
  const isSuperAdmin = Boolean(
    user && Array.isArray((user as { roles?: string[] }).roles) && (user as { roles?: string[] }).roles!.includes('super_admin'),
  )

  const [viewMode, setViewMode] = useState<'map' | 'guide'>('map')
  const [query, setQuery] = useState('')
  const [showPlatformOps, setShowPlatformOps] = useState<boolean>(isSuperAdmin)
  const [onlyWithGaps, setOnlyWithGaps] = useState<boolean>(false)
  const [selectedId, setSelectedId] = useState<string>(APP_MAP_ENTRIES[0]?.id || 'studio-overview')
  const [copiedMd, setCopiedMd] = useState(false)

  // Deep-link support from DashboardHelpModal (?surface=<id> or #<id>)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const target = (params.get('surface') || window.location.hash.replace(/^#/, '') || '').trim()
    if (!target) return
    const match = APP_MAP_ENTRIES.find((e) => e.id === target)
    if (match) {
      if (match.superAdminOnly) setShowPlatformOps(true)
      setSelectedId(match.id)
      setViewMode('map')
    }
  }, [])

  const includeOps = isSuperAdmin || showPlatformOps

  const filteredEntries = useMemo(
    () => filterAppMapEntries({ query, includePlatformOps: includeOps, onlyWithGaps }),
    [query, includeOps, onlyWithGaps],
  )

  const totalGapEntries = useMemo(
    () => APP_MAP_ENTRIES.filter((e) => e.gaps.length > 0 || e.status !== 'live_verified').length,
    [],
  )

  const activeEntry: AppMapEntry | null = useMemo(() => {
    const exact = filteredEntries.find((e) => e.id === selectedId)
    return exact || filteredEntries[0] || null
  }, [filteredEntries, selectedId])

  const groupedBySection = useMemo(() => {
    const map = new Map<AppMapSectionKey, AppMapEntry[]>()
    for (const sec of APP_MAP_SECTIONS) {
      if (sec.superAdminOnly && !includeOps) continue
      const items = filteredEntries.filter((e) => e.section === sec.key)
      if (items.length > 0) {
        map.set(sec.key, items)
      }
    }
    return map
  }, [filteredEntries, includeOps])

  const uniqueTestSuiteCount = useMemo(() => {
    const set = new Set<string>()
    for (const e of APP_MAP_ENTRIES) {
      for (const t of e.testSuites) set.add(t)
    }
    return set.size
  }, [])

  const handleCopyMarkdown = async () => {
    try {
      const md = exportAppMapAsMarkdown(filteredEntries)
      await navigator.clipboard.writeText(md)
      setCopiedMd(true)
      setTimeout(() => setCopiedMd(false), 2000)
    } catch {
      // Clipboard unavailable
    }
  }

  if (viewMode === 'guide') {
    return (
      <div className="space-y-4">
        <div className="container pt-4 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setViewMode('map')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted transition"
          >
            ← Back to 1-to-1 Application Map
          </button>
        </div>
        <LearnExperience />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-primary">
              <Layers className="h-3 w-3" />
              1-to-1 Application Map & Meta-Layer
            </span>
            <span className="rounded-full border border-border bg-muted/50 px-2.5 py-0.5 font-mono text-[11px] text-muted-foreground">
              v{APP_MAP_VERSION} ({APP_MAP_UPDATED_AT}) · {APP_MAP_ENTRIES.length} Mapped Pages · {uniqueTestSuiteCount} Guarded Test Suites
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Angel OS Dashboard & Brochure Documentation
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            One-to-one map of every Dashboard surface and public Brochure route—what it manages,
            who can access it, which events fire, where it logs, and which automated unit tests
            verify it.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setOnlyWithGaps((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold shadow-sm transition ${
              onlyWithGaps
                ? 'border-amber-500/60 bg-amber-500/20 text-amber-700 dark:text-amber-200'
                : 'border-border bg-card text-foreground hover:bg-muted'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
            {onlyWithGaps ? `Showing Gaps (${totalGapEntries})` : `Gaps & Untested (${totalGapEntries})`}
          </button>
          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground shadow-sm transition hover:bg-muted"
          >
            {copiedMd ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
            {copiedMd ? 'Copied Meta-Layer MD' : 'Copy Meta-Layer MD'}
          </button>
          <button
            type="button"
            onClick={() => setViewMode('guide')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs font-semibold text-muted-foreground transition hover:text-foreground"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Philosophy & Operator Guide
          </button>
        </div>
      </div>

      {/* 2-Pane Explorer */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Left Rail: 1-to-1 Mirror of Dashboard Sidebar */}
        <aside className="lg:col-span-4 rounded-xl border border-border bg-card shadow-sm overflow-hidden">
          <div className="border-b border-border p-3 space-y-2.5 bg-muted/20">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter pages, events, logs, tests..."
                className="h-8 w-full rounded-md border border-border bg-background pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {!isSuperAdmin && (
              <label className="flex items-center gap-2 text-[11px] text-muted-foreground cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showPlatformOps}
                  onChange={(e) => setShowPlatformOps(e.target.checked)}
                  className="rounded border-border"
                />
                Include super_admin Platform Ops pages
              </label>
            )}
          </div>

          <nav className="max-h-[640px] overflow-y-auto p-2 space-y-4">
            {Array.from(groupedBySection.entries()).map(([secKey, items]) => {
              const secMeta = APP_MAP_SECTIONS.find((s) => s.key === secKey)
              return (
                <div key={secKey}>
                  <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    {secMeta?.label || secKey}
                  </div>
                  <div className="space-y-0.5">
                    {items.map((item) => {
                      const isSelected = activeEntry?.id === item.id
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedId(item.id)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                            isSelected
                              ? 'bg-primary text-primary-foreground font-semibold shadow-sm'
                              : 'text-foreground hover:bg-muted/60'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${
                                isSelected ? 'bg-primary-foreground' : STATUS_META[item.status].dotClass
                              }`}
                            />
                            <span className="truncate">{item.title}</span>
                          </span>
                          <span
                            className={`shrink-0 font-mono text-[10px] ${
                              isSelected ? 'text-primary-foreground/80' : 'text-muted-foreground'
                            }`}
                          >
                            {item.gaps.length > 0 ? `${item.gaps.length}g` : `${item.testSuites.length}t`}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
            {filteredEntries.length === 0 && (
              <p className="p-4 text-center text-xs text-muted-foreground">
                No matching pages in the App Map.
              </p>
            )}
          </nav>
        </aside>

        {/* Right Pane: Selected Page Anatomy */}
        <section className="lg:col-span-8">
          {activeEntry ? (
            <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-5">
              {/* Top Title & Open Live Link */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-muted px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      {activeEntry.section}
                    </span>
                    <code className="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-primary">
                      {activeEntry.route}
                    </code>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        STATUS_META[activeEntry.status].badgeClass
                      }`}
                    >
                      {activeEntry.status === 'live_verified' ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : activeEntry.status === 'wired_untested' ? (
                        <Wrench className="h-3 w-3" />
                      ) : (
                        <AlertTriangle className="h-3 w-3" />
                      )}
                      {STATUS_META[activeEntry.status].label}
                    </span>
                  </div>
                  <h2 className="mt-2 text-xl font-bold text-foreground">{activeEntry.title}</h2>
                  <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
                    {activeEntry.summary}
                  </p>
                </div>

                <Link
                  href={activeEntry.route}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:opacity-90"
                >
                  Open Live Page
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>

              {/* Access Roles */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground mr-1">
                  <Shield className="h-3.5 w-3.5" />
                  Access:
                </span>
                {activeEntry.roles.map((role) => (
                  <span
                    key={role}
                    className={`rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                      ROLE_STYLES[role] || 'bg-muted text-foreground border-border'
                    }`}
                  >
                    {role}
                  </span>
                ))}
              </div>

              {/* Screenshot Preview Slot */}
              <ScreenshotSlot key={activeEntry.id} entry={activeEntry} />

              {/* Known Gaps & Next Wiring Callout */}
              {activeEntry.gaps.length > 0 && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Known Gaps & Next Wiring ({activeEntry.gaps.length})
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-xs text-foreground/90 list-disc pl-4">
                    {activeEntry.gaps.map((gap, i) => (
                      <li key={i}>{gap}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Capabilities & Sub-Features */}
              {activeEntry.capabilities.length > 0 && (
                <div className="rounded-lg border border-border bg-muted/15 p-3.5">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground">
                    <Sparkles className="h-3.5 w-3.5 text-primary" />
                    Capabilities, Applets & Sub-Features
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground list-disc pl-4">
                    {activeEntry.capabilities.map((cap, i) => (
                      <li key={i}>{cap}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 2x2 Architectural Grid */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-lg border border-border bg-muted/20 p-3.5">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground">
                    <Database className="h-3.5 w-3.5 text-sky-500" />
                    What It Manages
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground list-disc pl-4">
                    {activeEntry.manages.map((m, i) => (
                      <li key={i}>{m}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-lg border border-border bg-muted/20 p-3.5">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground">
                    <Activity className="h-3.5 w-3.5 text-amber-500" />
                    Events & Side Effects
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground list-disc pl-4">
                    {activeEntry.events.map((ev, i) => (
                      <li key={i}>{ev}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-lg border border-border bg-muted/20 p-3.5">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground">
                    <ScrollText className="h-3.5 w-3.5 text-emerald-500" />
                    Where It Logs
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-xs text-muted-foreground list-disc pl-4">
                    {activeEntry.logsTo.map((lg, i) => (
                      <li key={i}>{lg}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-lg border border-border bg-muted/20 p-3.5">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground">
                    <FlaskConical className="h-3.5 w-3.5 text-purple-500" />
                    Guarded By Unit & Audit Tests
                  </h3>
                  <ul className="mt-2 space-y-1.5 font-mono text-[11px] text-muted-foreground list-disc pl-4">
                    {activeEntry.testSuites.map((ts, i) => (
                      <li key={i}>{ts}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Backing API Endpoints */}
              <div className="rounded-lg border border-border bg-muted/10 p-3.5">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground">
                  <Terminal className="h-3.5 w-3.5 text-muted-foreground" />
                  Backing API Endpoints
                </h3>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {activeEntry.endpoints.map((ep) => (
                    <code
                      key={ep}
                      className="rounded border border-border bg-background px-2 py-0.5 font-mono text-[11px] text-foreground"
                    >
                      {ep}
                    </code>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  )
}
