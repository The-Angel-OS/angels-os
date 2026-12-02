'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'

interface TemplateData {
  preset: 'trip_memoir' | 'history_dossier' | 'creator_doc' | 'custom'
  lens: 'memoir' | 'history'
  voice: string
  lookFor: string[]
  ignore: string[]
  reportSections: string[]
  maxFactsPerVideo: number
  includeTimestampLinks: boolean
}

interface StatusPayload {
  tenant: { id: number; name: string; slug: string }
  model: string
  template: TemplateData
  transcriptPosts: number
  transcriptChars: number
  runs: Array<{ granularity: string; status: string; count: number; inputTokens: number; outputTokens: number }>
  facts: { n?: number; time_keys?: number; places?: number; earliest?: string | null; latest?: string | null }
  documents: Array<{ style: string; count: number; inputTokens: number; outputTokens: number }>
  spend: { inputTokens: number; outputTokens: number; estUsd: number }
  fullMapEstimate: { inputTokens: number; estUsdMedium: number }
}

interface LedgerSource {
  factId: number
  postId: number
  postSlug: string | null
  postTitle: string | null
  startSec: number | null
  quote: string | null
  url: string | null
  granularity: string
}

interface LedgerEntry {
  timeKey: string
  timeSort: string
  placeName: string | null
  placeSlug: string | null
  lat: number | null
  lng: number | null
  facts: Array<{
    fact: string
    kind: string
    basis: string
    entities: string[]
    sources: LedgerSource[]
  }>
}

type StudioTab = 'timeline' | 'batches' | 'template'

function formatClock(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return ''
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

const PRESET_LABELS: Record<'trip_memoir' | 'history_dossier' | 'creator_doc', string> = {
  trip_memoir: 'Trip & Ministry Memoir',
  history_dossier: 'Historical / Research Dossier',
  creator_doc: 'Creator Documentary',
}

export function ChronicleStudioClient({ tenantRef }: { tenantRef: string }) {
  const [tab, setTab] = useState<StudioTab>('timeline')
  const [status, setStatus] = useState<StatusPayload | null>(null)
  const [ledger, setLedger] = useState<LedgerEntry[]>([])
  const [presets, setPresets] = useState<Record<string, TemplateData>>({})
  const [template, setTemplate] = useState<TemplateData | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [batchLog, setBatchLog] = useState<string[]>([])

  // Timeline filters
  const [search, setSearch] = useState('')
  const [placeFilter, setPlaceFilter] = useState('')
  const [fromYear, setFromYear] = useState('')
  const [toYear, setToYear] = useState('')

  // Inline fact edit state
  const [editingFact, setEditingFact] = useState<{
    factId: number
    fact: string
    date: string
    placeName: string
    quote: string
  } | null>(null)

  // Batch controls
  const [mapGranularity, setMapGranularity] = useState<'coarse' | 'medium' | 'deep'>('medium')
  const [mapLimit, setMapLimit] = useState(4)
  const [retryErrors, setRetryErrors] = useState(false)
  const [reportLimit, setReportLimit] = useState(2)
  const [composeStyle, setComposeStyle] = useState<'memoir' | 'chronicle' | 'history'>('memoir')
  const [composePeriod, setComposePeriod] = useState<'year' | 'decade' | 'month'>('year')

  // Template textareas (1 item per line)
  const [lookForText, setLookForText] = useState('')
  const [ignoreText, setIgnoreText] = useState('')
  const [sectionsText, setSectionsText] = useState('')

  const syncTemplateDraft = useCallback((tpl: TemplateData) => {
    setTemplate(tpl)
    setLookForText(tpl.lookFor.join('\n'))
    setIgnoreText(tpl.ignore.join('\n'))
    setSectionsText(tpl.reportSections.join('\n'))
  }, [])

  const loadAll = useCallback(async () => {
    setLoading(true)
    setBanner(null)
    try {
      const qs = `tenant=${encodeURIComponent(tenantRef)}`
      const [sRes, tRes, tplRes] = await Promise.all([
        fetch(`/api/provision-ops/chronicle/status?${qs}`),
        fetch(`/api/provision-ops/chronicle/timeline?${qs}`),
        fetch(`/api/provision-ops/chronicle/template?${qs}`),
      ])
      if (!sRes.ok) throw new Error((await sRes.json().catch(() => ({}))).error || `Status HTTP ${sRes.status}`)
      const sData = (await sRes.json()) as StatusPayload
      setStatus(sData)

      if (tRes.ok) {
        const tData = (await tRes.json()) as { ledger?: LedgerEntry[] }
        setLedger(Array.isArray(tData.ledger) ? tData.ledger : [])
      }
      if (tplRes.ok) {
        const tplData = (await tplRes.json()) as { template: TemplateData; presets?: Record<string, TemplateData> }
        syncTemplateDraft(tplData.template)
        if (tplData.presets) setPresets(tplData.presets)
      } else if (sData.template) {
        syncTemplateDraft(sData.template)
      }
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to load Chronicle Studio' })
    } finally {
      setLoading(false)
    }
  }, [tenantRef, syncTemplateDraft])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const uniquePlaces = useMemo(() => {
    const map = new Map<string, string>()
    for (const e of ledger) {
      if (e.placeSlug && e.placeName) map.set(e.placeSlug, e.placeName)
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]))
  }, [ledger])

  const filteredLedger = useMemo(() => {
    const q = search.trim().toLowerCase()
    return ledger
      .filter((e) => {
        if (placeFilter && e.placeSlug !== placeFilter) return false
        if (fromYear && e.timeSort < fromYear) return false
        if (toYear && e.timeSort > `${toYear}~`) return false
        if (!q) return true
        if ((e.placeName || '').toLowerCase().includes(q) || e.timeKey.toLowerCase().includes(q)) return true
        return e.facts.some(
          (f) =>
            f.fact.toLowerCase().includes(q) ||
            f.entities.some((ent) => ent.toLowerCase().includes(q)) ||
            f.sources.some((s) => (s.quote || '').toLowerCase().includes(q) || (s.postTitle || '').toLowerCase().includes(q)),
        )
      })
  }, [ledger, search, placeFilter, fromYear, toYear])

  const mappedMediumCount = useMemo(() => {
    if (!status) return 0
    return status.runs
      .filter((r) => r.granularity === 'medium' && (r.status === 'done' || r.status === 'empty'))
      .reduce((acc, r) => acc + r.count, 0)
  }, [status])

  const reportDoneCount = useMemo(() => {
    if (!status) return 0
    return status.runs
      .filter((r) => r.granularity === 'report' && r.status === 'done')
      .reduce((acc, r) => acc + r.count, 0)
  }, [status])

  const appendLog = (line: string) => {
    setBatchLog((prev) => [`[${new Date().toLocaleTimeString()}] ${line}`, ...prev].slice(0, 40))
  }

  const runMapBatch = async () => {
    setBusy('map')
    setBanner(null)
    try {
      const qs = new URLSearchParams({
        tenant: tenantRef,
        granularity: mapGranularity,
        limit: String(mapLimit),
        concurrency: '2',
        ...(retryErrors ? { retryErrors: '1' } : {}),
      })
      const res = await fetch(`/api/provision-ops/chronicle/map?${qs}`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      if (data.done) {
        appendLog(`MAP (${mapGranularity}): All transcripts already mapped.`)
        setBanner({ kind: 'ok', text: `All transcripts are already mapped at ${mapGranularity} granularity.` })
      } else {
        appendLog(`MAP (${mapGranularity}): ${data.processed} videos → ${data.facts} facts (${data.errors} errors, ~$${data.spend?.estUsd ?? 0})`)
        setBanner({ kind: 'ok', text: `Mapped ${data.processed} videos → ${data.facts} new facts.` })
      }
      await loadAll()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Map batch failed'
      appendLog(`MAP ERROR: ${msg}`)
      setBanner({ kind: 'err', text: msg })
    } finally {
      setBusy(null)
    }
  }

  const runReportBatch = async () => {
    setBusy('report')
    setBanner(null)
    try {
      const qs = new URLSearchParams({
        tenant: tenantRef,
        limit: String(reportLimit),
        concurrency: '2',
        ...(retryErrors ? { retryErrors: '1' } : {}),
      })
      const res = await fetch(`/api/provision-ops/chronicle/report?${qs}`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      if (data.done) {
        appendLog('REPORT: All transcript posts already have Enhanced Post reports.')
        setBanner({ kind: 'ok', text: 'All transcript posts already have Enhanced Post reports.' })
      } else {
        appendLog(`REPORT: Enhanced ${data.processed} posts (${data.errors} errors, ~$${data.spend?.estUsd ?? 0})`)
        setBanner({ kind: 'ok', text: `Generated Enhanced Post reports on ${data.processed} posts.` })
      }
      await loadAll()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Report batch failed'
      appendLog(`REPORT ERROR: ${msg}`)
      setBanner({ kind: 'err', text: msg })
    } finally {
      setBusy(null)
    }
  }

  const runComposeBatch = async () => {
    setBusy('compose')
    setBanner(null)
    try {
      const qs = new URLSearchParams({
        tenant: tenantRef,
        style: composeStyle,
        period: composePeriod,
        limit: '2',
      })
      const res = await fetch(`/api/provision-ops/chronicle/compose?${qs}`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      if (data.done) {
        appendLog(`COMPOSE (${composeStyle}/${composePeriod}): No pending chapters left.`)
        setBanner({ kind: 'ok', text: 'All eligible chapters are already composed.' })
      } else {
        appendLog(`COMPOSE (${composeStyle}/${composePeriod}): Wrote ${data.processed} chapters (${data.remaining} remaining).`)
        setBanner({ kind: 'ok', text: `Composed ${data.processed} chapters (${data.remaining} remaining).` })
      }
      await loadAll()
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Compose failed'
      appendLog(`COMPOSE ERROR: ${msg}`)
      setBanner({ kind: 'err', text: msg })
    } finally {
      setBusy(null)
    }
  }

  const saveTemplate = async () => {
    if (!template) return
    setBusy('template')
    setBanner(null)
    try {
      const payload: TemplateData = {
        ...template,
        lookFor: lookForText.split('\n').map((s) => s.trim()).filter(Boolean),
        ignore: ignoreText.split('\n').map((s) => s.trim()).filter(Boolean),
        reportSections: sectionsText.split('\n').map((s) => s.trim()).filter(Boolean),
      }
      const res = await fetch(`/api/provision-ops/chronicle/template?tenant=${encodeURIComponent(tenantRef)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ template: payload }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      syncTemplateDraft(data.template)
      setBanner({ kind: 'ok', text: 'Chronicle template saved. Future Map & Enhanced Post runs will use it.' })
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to save template' })
    } finally {
      setBusy(null)
    }
  }

  const saveFactEdit = async () => {
    if (!editingFact) return
    setBusy('fact')
    try {
      const res = await fetch(`/api/provision-ops/chronicle/fact?tenant=${encodeURIComponent(tenantRef)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update',
          factId: editingFact.factId,
          fact: editingFact.fact,
          date: editingFact.date || null,
          placeName: editingFact.placeName || null,
          quote: editingFact.quote || null,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
      setEditingFact(null)
      setBanner({ kind: 'ok', text: `Updated fact #${editingFact.factId}.` })
      await loadAll()
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to update fact' })
    } finally {
      setBusy(null)
    }
  }

  const removeFact = async (factId: number) => {
    if (!window.confirm('Delete this fact from the timeline ledger?')) return
    setBusy('fact')
    try {
      const res = await fetch(`/api/provision-ops/chronicle/fact?tenant=${encodeURIComponent(tenantRef)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', factId }),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      setBanner({ kind: 'ok', text: `Deleted fact #${factId}.` })
      await loadAll()
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to delete fact' })
    } finally {
      setBusy(null)
    }
  }

  const applyPreset = (presetKey: 'trip_memoir' | 'history_dossier' | 'creator_doc') => {
    const p = presets[presetKey]
    if (p) syncTemplateDraft(p)
  }

  const qs = `tenant=${encodeURIComponent(tenantRef)}`

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Chronicle Studio</h1>
          <p className="text-sm text-muted-foreground">
            {status?.tenant?.name ? `${status.tenant.name} · ` : ''}
            YouTube Transcripts → Enhanced Post Reports, Time+Geo Fact Ledger &amp; Exportable Books
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a
            href={`/api/provision-ops/chronicle/timeline?${qs}&format=md`}
            target="_blank"
            rel="noreferrer"
            className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
          >
            Export Timeline (.md)
          </a>
          <a
            href={`/api/provision-ops/chronicle/document?${qs}&style=${composeStyle}&format=md`}
            target="_blank"
            rel="noreferrer"
            className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted"
          >
            Export Book (.md)
          </a>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading || Boolean(busy)}
            className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-lg border border-border bg-card p-3">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Transcripts</div>
          <div className="mt-1 text-xl font-semibold">{status?.transcriptPosts ?? '—'}</div>
        </div>
        <div className="rounded-lg border border-border bg-card p-3">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Mapped (Med)</div>
          <div className="mt-1 text-xl font-semibold">
            {mappedMediumCount}
            {status?.transcriptPosts ? <span className="text-xs font-normal text-muted-foreground"> / {status.transcriptPosts}</span> : null}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-3">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Enhanced Posts</div>
          <div className="mt-1 text-xl font-semibold">{reportDoneCount}</div>
        </div>
        <div className="rounded-lg border border-border bg-card p-3">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Ledger Facts</div>
          <div className="mt-1 text-xl font-semibold">{status?.facts?.n ?? 0}</div>
        </div>
        <div className="rounded-lg border border-border bg-card p-3">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Places / Span</div>
          <div className="mt-1 text-sm font-semibold">
            {status?.facts?.places ?? 0} places
            <div className="truncate text-[11px] font-normal text-muted-foreground">
              {status?.facts?.earliest ? `${status.facts.earliest.slice(0, 4)}–${(status.facts.latest || '').slice(0, 4)}` : 'No dates yet'}
            </div>
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-3">
          <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Est. Spend</div>
          <div className="mt-1 text-xl font-semibold">${(status?.spend?.estUsd ?? 0).toFixed(3)}</div>
          <div className="text-[11px] text-muted-foreground">
            Full map ~${(status?.fullMapEstimate?.estUsdMedium ?? 0).toFixed(2)}
          </div>
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-md border px-3 py-2 text-sm ${
            banner.kind === 'err'
              ? 'border-destructive/40 bg-destructive/10 text-destructive'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Tab Bar */}
      <div className="flex gap-2 border-b border-border">
        {([
          ['timeline', `Timeline & Ledger (${filteredLedger.length})`],
          ['batches', 'Batch Runner & Reports'],
          ['template', 'Extraction Template'],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
              tab === key
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: TIMELINE & LEDGER */}
      {tab === 'timeline' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search facts, quotes, people, videos…"
              className="rounded-md border border-border bg-background px-3 py-1.5 text-sm sm:col-span-2"
            />
            <select
              value={placeFilter}
              onChange={(e) => setPlaceFilter(e.target.value)}
              className="rounded-md border border-border bg-background px-3 py-1.5 text-sm"
            >
              <option value="">All places ({uniquePlaces.length})</option>
              {uniquePlaces.map(([slug, name]) => (
                <option key={slug} value={slug}>
                  {name}
                </option>
              ))}
            </select>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={fromYear}
                onChange={(e) => setFromYear(e.target.value)}
                placeholder="From (e.g. 2020)"
                className="w-1/2 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
              />
              <input
                type="text"
                value={toYear}
                onChange={(e) => setToYear(e.target.value)}
                placeholder="To (e.g. 2026)"
                className="w-1/2 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
              />
            </div>
          </div>

          {filteredLedger.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
              {loading
                ? 'Loading timeline ledger…'
                : 'No timeline facts yet. Switch to "Batch Runner & Reports" to map your first batch of YouTube transcripts.'}
            </div>
          ) : (
            <div className="space-y-3">
              {filteredLedger.map((entry) => (
                <div key={`${entry.timeKey}|${entry.placeSlug || '_'}`} className="rounded-lg border border-border bg-card p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-primary/15 px-2 py-0.5 text-xs font-semibold text-primary">
                        {entry.timeKey}
                      </span>
                      {entry.placeName && (
                        <span className="text-sm font-medium">{entry.placeName}</span>
                      )}
                      {entry.lat !== null && entry.lng !== null && (
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                          📍 {entry.lat.toFixed(2)}, {entry.lng.toFixed(2)}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-muted-foreground">{entry.facts.length} fact(s)</span>
                  </div>

                  <ul className="space-y-2.5">
                    {entry.facts.map((f, idx) => {
                      const primarySrc = f.sources[0]
                      return (
                        <li key={`${primarySrc?.factId ?? idx}`} className="rounded-md border border-border/60 bg-background/60 p-3">
                          <div className="flex items-start justify-between gap-3">
                            <p className="text-sm leading-relaxed">{f.fact}</p>
                            {primarySrc && (
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEditingFact({
                                      factId: primarySrc.factId,
                                      fact: f.fact,
                                      date: entry.timeKey === 'undated' ? '' : entry.timeKey,
                                      placeName: entry.placeName || '',
                                      quote: primarySrc.quote || '',
                                    })
                                  }
                                  className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void removeFact(primarySrc.factId)}
                                  className="rounded px-1.5 py-0.5 text-[11px] text-destructive hover:bg-destructive/10"
                                >
                                  Delete
                                </button>
                              </div>
                            )}
                          </div>
                          {primarySrc?.quote && (
                            <blockquote className="mt-1.5 border-l-2 border-primary/40 pl-2.5 text-xs italic text-muted-foreground">
                              “{primarySrc.quote}”
                            </blockquote>
                          )}
                          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">{f.kind}</span>
                            <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">{f.basis}</span>
                            {f.entities.map((ent) => (
                              <span key={ent} className="rounded bg-secondary px-1.5 py-0.5 text-secondary-foreground">
                                {ent}
                              </span>
                            ))}
                            {f.sources.map((s) =>
                              s.url ? (
                                <a
                                  key={s.factId}
                                  href={s.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="rounded bg-primary/10 px-1.5 py-0.5 font-medium text-primary hover:underline"
                                >
                                  ▶ {(s.postTitle || `Post #${s.postId}`).slice(0, 36)} {formatClock(s.startSec)}
                                </a>
                              ) : null,
                            )}
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {/* Inline Edit Modal */}
          {editingFact && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
              <div className="w-full max-w-lg space-y-3 rounded-lg border border-border bg-card p-5 shadow-xl">
                <h3 className="text-base font-semibold">Edit Fact #{editingFact.factId}</h3>
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-muted-foreground">Fact</label>
                  <textarea
                    rows={3}
                    value={editingFact.fact}
                    onChange={(e) => setEditingFact({ ...editingFact, fact: e.target.value })}
                    className="w-full rounded-md border border-border bg-background p-2 text-sm"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground">Date (YYYY / YYYY-MM-DD)</label>
                      <input
                        value={editingFact.date}
                        onChange={(e) => setEditingFact({ ...editingFact, date: e.target.value })}
                        className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-muted-foreground">Place</label>
                      <input
                        value={editingFact.placeName}
                        onChange={(e) => setEditingFact({ ...editingFact, placeName: e.target.value })}
                        className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
                      />
                    </div>
                  </div>
                  <label className="block text-xs font-medium text-muted-foreground">Verbatim Quote</label>
                  <input
                    value={editingFact.quote}
                    onChange={(e) => setEditingFact({ ...editingFact, quote: e.target.value })}
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingFact(null)}
                    className="rounded-md border border-border px-3 py-1.5 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={busy === 'fact'}
                    onClick={() => void saveFactEdit()}
                    className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"
                  >
                    {busy === 'fact' ? 'Saving…' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: BATCH RUNNER & REPORTS */}
      {tab === 'batches' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {/* 1. Map Transcripts */}
            <div className="flex flex-col justify-between rounded-lg border border-border bg-card p-4">
              <div className="space-y-2">
                <h2 className="text-base font-semibold">1. Map Transcripts → Ledger</h2>
                <p className="text-xs text-muted-foreground">
                  Extracts dated, geo-tagged facts and verbatim quotes from unmapped YouTube transcripts using your active template.
                </p>
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <div>
                    <label className="block text-[11px] text-muted-foreground">Granularity</label>
                    <select
                      value={mapGranularity}
                      onChange={(e) => setMapGranularity(e.target.value as 'coarse' | 'medium' | 'deep')}
                      className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-xs"
                    >
                      <option value="coarse">Coarse (≤8)</option>
                      <option value="medium">Medium (≤20)</option>
                      <option value="deep">Deep (≤50)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-muted-foreground">Batch Size</label>
                    <input
                      type="number"
                      min={1}
                      max={15}
                      value={mapLimit}
                      onChange={(e) => setMapLimit(Number(e.target.value) || 4)}
                      className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-xs"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 pt-1 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={retryErrors}
                    onChange={(e) => setRetryErrors(e.target.checked)}
                  />
                  Retry previously failed posts
                </label>
              </div>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void runMapBatch()}
                className="mt-4 w-full rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {busy === 'map' ? 'Mapping batch…' : `Map Next ${mapLimit} Videos`}
              </button>
            </div>

            {/* 2. Enhanced Post Reports */}
            <div className="flex flex-col justify-between rounded-lg border border-border bg-card p-4">
              <div className="space-y-2">
                <h2 className="text-base font-semibold">2. Enhanced Post Reports</h2>
                <p className="text-xs text-muted-foreground">
                  Rewrites each video transcript into a complete editorial report (route, stops, key dialog moments with clickable timestamp links) directly on the Post.
                </p>
                <div className="pt-2">
                  <label className="block text-[11px] text-muted-foreground">Posts per Batch</label>
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={reportLimit}
                    onChange={(e) => setReportLimit(Number(e.target.value) || 2)}
                    className="mt-1 w-28 rounded border border-border bg-background px-2 py-1 text-xs"
                  />
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void runReportBatch()}
                className="mt-4 w-full rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {busy === 'report' ? 'Writing reports…' : `Enhance Next ${reportLimit} Posts`}
              </button>
            </div>

            {/* 3. Compose Book Chapters */}
            <div className="flex flex-col justify-between rounded-lg border border-border bg-card p-4">
              <div className="space-y-2">
                <h2 className="text-base font-semibold">3. Compose Book Chapters</h2>
                <p className="text-xs text-muted-foreground">
                  Synthesizes your Time+Geo Fact Ledger into chronological chapters with clickable video-timestamp footnotes.
                </p>
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <div>
                    <label className="block text-[11px] text-muted-foreground">Style</label>
                    <select
                      value={composeStyle}
                      onChange={(e) => setComposeStyle(e.target.value as 'memoir' | 'chronicle' | 'history')}
                      className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-xs"
                    >
                      <option value="memoir">Memoir (1st person)</option>
                      <option value="chronicle">Chronicle (3rd person)</option>
                      <option value="history">History Dossier</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-muted-foreground">Chapter Scope</label>
                    <select
                      value={composePeriod}
                      onChange={(e) => setComposePeriod(e.target.value as 'year' | 'decade' | 'month')}
                      className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-xs"
                    >
                      <option value="year">By Year</option>
                      <option value="decade">By Decade</option>
                      <option value="month">By Month</option>
                    </select>
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => void runComposeBatch()}
                className="mt-4 w-full rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                {busy === 'compose' ? 'Composing chapters…' : 'Compose Next 2 Chapters'}
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Session Activity Log</h3>
              <span className="text-xs text-muted-foreground">
                Tip: Enable <code>chronicler-batch</code> in Scheduled Jobs for hands-free overnight mapping (posts to AI Bus → #scheduler).
              </span>
            </div>
            {batchLog.length === 0 ? (
              <p className="text-xs text-muted-foreground">No batches run in this browser session yet.</p>
            ) : (
              <pre className="max-h-48 overflow-y-auto rounded bg-muted/50 p-3 text-xs leading-relaxed">
                {batchLog.join('\n')}
              </pre>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: EXTRACTION TEMPLATE */}
      {tab === 'template' && template && (
        <div className="space-y-4 rounded-lg border border-border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">Standard Extraction &amp; Report Template</h2>
              <p className="text-xs text-muted-foreground">
                Controls what The Chronicler looks for during transcript mapping and how Enhanced Post Reports are structured for this portal.
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['trip_memoir', 'history_dossier', 'creator_doc'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyPreset(key)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                    template.preset === key
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {PRESET_LABELS[key]}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground">Lens</label>
              <select
                value={template.lens}
                onChange={(e) => setTemplate({ ...template, lens: e.target.value as 'memoir' | 'history', preset: 'custom' })}
                className="mt-1 w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm"
              >
                <option value="memoir">Memoir (lived story, trips, people, reflections)</option>
                <option value="history">History (claims, dates, structures, citations)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground">Max Facts per Video (4–50)</label>
              <input
                type="number"
                min={4}
                max={50}
                value={template.maxFactsPerVideo}
                onChange={(e) => setTemplate({ ...template, maxFactsPerVideo: Number(e.target.value) || 20 })}
                className="mt-1 w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm"
              />
            </div>
            <div className="flex items-end pb-1.5">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={template.includeTimestampLinks}
                  onChange={(e) => setTemplate({ ...template, includeTimestampLinks: e.target.checked })}
                />
                Include clickable <code>[▶ MM:SS]</code> YouTube links
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground">Voice &amp; Editorial Style</label>
            <input
              type="text"
              value={template.voice}
              onChange={(e) => setTemplate({ ...template, voice: e.target.value, preset: 'custom' })}
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground">What to Capture (1 per line)</label>
              <textarea
                rows={6}
                value={lookForText}
                onChange={(e) => setLookForText(e.target.value)}
                className="mt-1 w-full rounded-md border border-border bg-background p-2.5 text-xs leading-relaxed"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground">What to Ignore (1 per line)</label>
              <textarea
                rows={6}
                value={ignoreText}
                onChange={(e) => setIgnoreText(e.target.value)}
                className="mt-1 w-full rounded-md border border-border bg-background p-2.5 text-xs leading-relaxed"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground">Enhanced Post Report Sections (1 per line)</label>
              <textarea
                rows={6}
                value={sectionsText}
                onChange={(e) => setSectionsText(e.target.value)}
                className="mt-1 w-full rounded-md border border-border bg-background p-2.5 text-xs leading-relaxed"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy === 'template'}
              onClick={() => void saveTemplate()}
              className="rounded-md bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
            >
              {busy === 'template' ? 'Saving…' : 'Save Template'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
