'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import type { YouTubeConnectionStatus } from '@/lib/youtube/youtubeOAuth'
import {
  formatDurationMs,
  getJobScope,
  JOB_PROCESSOR_TYPES,
  SCHEDULE_PRESETS,
  type JobCategory,
  type JobConfigFieldDef,
  type JobScope,
  type ProcessorTypeId,
  type ScheduledJobView,
} from '@/utilities/scheduledJobs'
import { VideoHarvesterPanel } from '@/components/settings/VideoHarvesterPanel'

function GenericJobConfigForm({
  jobId,
  fields,
  onSaved,
}: {
  jobId: string
  fields: JobConfigFieldDef[]
  onSaved: (msg: string) => void
}) {
  const [values, setValues] = useState<Record<string, unknown>>(() => {
    const init: Record<string, unknown> = {}
    for (const f of fields) init[f.key] = f.defaultValue
    return init
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    fetch(`/api/jobs-ops/config?jobId=${encodeURIComponent(jobId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { values?: Record<string, unknown> } | null) => {
        if (active && json?.values) setValues(json.values)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [jobId])

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await fetch('/api/jobs-ops/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId, values }),
      })
      if (res.ok) onSaved(`Saved configuration for ${jobId}.`)
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p className="text-xs text-muted-foreground">Loading job configuration…</p>

  return (
    <div className="space-y-4 rounded-lg border border-border bg-background p-4">
      <div className="space-y-3">
        {fields.map((f) => (
          <div key={f.key} className="space-y-1 text-xs">
            {f.type === 'boolean' ? (
              <label className="flex items-center gap-2 font-medium text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(values[f.key])}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.checked }))}
                  className="rounded border-border"
                />
                {f.label}
              </label>
            ) : f.type === 'select' ? (
              <>
                <label className="block font-medium text-foreground">{f.label}</label>
                <select
                  value={String(values[f.key] ?? f.defaultValue)}
                  onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  className="h-8 w-full rounded-md border border-border bg-card px-2 text-xs text-foreground"
                >
                  {(f.options || []).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <>
                <label className="block font-medium text-foreground">{f.label}</label>
                <input
                  type={f.type === 'number' ? 'number' : 'text'}
                  min={f.min}
                  max={f.max}
                  value={String(values[f.key] ?? f.defaultValue)}
                  onChange={(e) =>
                    setValues((v) => ({
                      ...v,
                      [f.key]: f.type === 'number' ? Number(e.target.value) : e.target.value,
                    }))
                  }
                  className="h-8 w-full rounded-md border border-border bg-card px-2.5 text-xs text-foreground"
                />
              </>
            )}
            {f.description && <p className="text-[11px] text-muted-foreground">{f.description}</p>}
          </div>
        ))}
      </div>
      <button
        type="button"
        disabled={saving}
        onClick={() => void handleSave()}
        className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
      >
        {saving ? 'Saving…' : 'Save Configuration'}
      </button>
    </div>
  )
}

interface JobHistoryPayload {
  job: ScheduledJobView
  schedulerMessages: Array<{
    id: number | string
    createdAt: string
    text: string
    durationMs?: number | null
  }>
  errorLogs: Array<{
    id: number | string
    createdAt: string
    level: string
    source: string
    message: string
    details?: string | null
    resolved?: boolean
  }>
  payloadJobs: Array<{
    id: number | string
    createdAt: string
    completedAt?: string | null
    taskSlug?: string
    hasError?: boolean
    totalTried?: number
    errorMessage?: string | null
  }>
}

interface JobsConsoleClientProps {
  initialJobs: ScheduledJobView[]
  failedQueueCount?: number
  autoRunEnabled?: boolean
  youtubeStatus?: YouTubeConnectionStatus
  tenantId?: number | string
  isPlatformAdmin?: boolean
}

const SCOPE_META: Record<JobScope, { label: string; pill: string }> = {
  portal: { label: 'Portal', pill: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  user: { label: 'Personal', pill: 'border-fuchsia-500/30 bg-fuchsia-500/10 text-fuchsia-600 dark:text-fuchsia-400' },
  platform: { label: 'Platform', pill: 'border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400' },
}

const CATEGORY_META: Record<JobCategory, { label: string; pill: string }> = {
  ops: { label: 'Platform Ops', pill: 'border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400' },
  comms: { label: 'Comms & CRM', pill: 'border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400' },
  content: { label: 'Content Sync', pill: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  commerce: { label: 'Commerce & Events', pill: 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400' },
}

export function JobsConsoleClient({
  initialJobs,
  failedQueueCount = 0,
  autoRunEnabled = false,
  youtubeStatus,
  tenantId,
  isPlatformAdmin = true,
}: JobsConsoleClientProps) {
  const [jobs, setJobs] = useState<ScheduledJobView[]>(initialJobs)
  // Default to Portal Automations so portal managers & super_admins immediately see THIS portal's jobs
  const [scopeFilter, setScopeFilter] = useState<'all' | JobScope>('portal')
  const [categoryFilter, setCategoryFilter] = useState<'all' | JobCategory>('all')
  const [runningIds, setRunningIds] = useState<Set<string>>(new Set())
  const [togglingIds, setTogglingIds] = useState<Set<string>>(new Set())
  const [schedulingIds, setSchedulingIds] = useState<Set<string>>(new Set())
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set())
  const [addOpen, setAddOpen] = useState(false)
  const [newProcType, setNewProcType] = useState<ProcessorTypeId>('daily-digest')
  const [newName, setNewName] = useState('')
  const [newInterval, setNewInterval] = useState<number>(1440)
  const [creating, setCreating] = useState(false)
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const youtubeOAuthHref = `/api/auth/google?youtube=1&redirect=${encodeURIComponent('/dashboard/admin/jobs')}${tenantId ? `&tenantId=${encodeURIComponent(String(tenantId))}` : ''}`

  // Surface confirmation banner when returning from Google YouTube OAuth (?youtubeConnect=ok)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const ytConnect = params.get('youtubeConnect')
    const ytChannel = params.get('channel')
    if (ytConnect === 'ok') {
      setToast({
        kind: 'ok',
        text: ytChannel
          ? `YouTube OAuth connected to "${ytChannel}" (2-way description & chapter sync active).`
          : 'YouTube OAuth connected (2-way description & chapter sync active).',
      })
    } else if (ytConnect === 'missing_refresh_token') {
      setToast({
        kind: 'err',
        text: 'Google did not return a refresh token. Click Reauthorize YouTube and approve offline access.',
      })
    } else if (ytConnect === 'error') {
      setToast({
        kind: 'err',
        text: 'YouTube OAuth connection failed. Check Error Logs for details.',
      })
    }
  }, [])

  // Detail Drawer state
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null)
  const [detailTab, setDetailTab] = useState<'configure' | 'scheduler' | 'errors' | 'queue'>('scheduler')
  const [history, setHistory] = useState<JobHistoryPayload | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [customMinutes, setCustomMinutes] = useState('')
  const [harvesterRefreshSignal, setHarvesterRefreshSignal] = useState(0)

  const selectedJob = useMemo(
    () => (selectedJobId ? jobs.find((j) => j.id === selectedJobId) || null : null),
    [jobs, selectedJobId],
  )

  const loadJobHistory = useCallback(async (jobId: string) => {
    setHistoryLoading(true)
    try {
      const res = await fetch(`/api/jobs-ops/history?jobId=${encodeURIComponent(jobId)}&limit=35`)
      const json = await res.json().catch(() => null)
      if (res.ok && json?.ok) {
        setHistory(json as JobHistoryPayload)
      }
    } catch {
      // Non-fatal
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  const openJobDetail = (job: ScheduledJobView, initialTab: 'configure' | 'scheduler' = 'scheduler') => {
    setSelectedJobId(job.id)
    setCustomMinutes(String(job.effectiveIntervalMinutes))
    setDetailTab(initialTab)
    setHistory(null)
    void loadJobHistory(job.id)
  }

  const handleCreateAutomation = async (e: React.FormEvent) => {
    e.preventDefault()
    const name = newName.trim()
    if (!name) return
    setCreating(true)
    try {
      const res = await fetch('/api/jobs-ops/instances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          processorType: newProcType,
          name,
          intervalMinutes: newInterval,
          ...(tenantId ? { tenantId } : {}),
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.ok || !json?.job) {
        showToast('err', json?.message || `Create failed (HTTP ${res.status})`)
        return
      }
      const created = json.job as ScheduledJobView
      setJobs((prev) => [created, ...prev])
      setNewName('')
      setAddOpen(false)
      showToast('ok', `Added "${created.name}" — configure its channels & filters now.`)
      openJobDetail(created, 'configure')
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Network error')
    } finally {
      setCreating(false)
    }
  }

  const handleDeleteAutomation = async (job: ScheduledJobView) => {
    if (!job.isDynamic) return
    setDeletingIds((prev) => new Set(prev).add(job.id))
    try {
      const res = await fetch('/api/jobs-ops/instances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete',
          jobId: job.id,
          ...(tenantId ? { tenantId } : {}),
        }),
      })
      if (res.ok) {
        setJobs((prev) => prev.filter((j) => j.id !== job.id))
        if (selectedJobId === job.id) setSelectedJobId(null)
        showToast('ok', `Removed "${job.name}"`)
      } else {
        const json = await res.json().catch(() => ({}))
        showToast('err', json?.message || `Delete failed (HTTP ${res.status})`)
      }
    } finally {
      setDeletingIds((prev) => {
        const next = new Set(prev)
        next.delete(job.id)
        return next
      })
    }
  }

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text })
    setTimeout(() => setToast((prev) => (prev?.text === text ? null : prev)), 7000)
  }

  const stats = useMemo(() => {
    const total = jobs.length
    const enabled = jobs.filter((j) => j.enabled).length
    const healthy = jobs.filter((j) => j.lastStatus === 'ok').length
    const errors = jobs.filter((j) => j.lastStatus === 'error').length
    return { total, enabled, healthy, errors }
  }, [jobs])

  const visibleJobs = useMemo(
    () =>
      jobs.filter((j) => {
        if (scopeFilter !== 'all' && getJobScope(j) !== scopeFilter) return false
        if (categoryFilter !== 'all' && j.category !== categoryFilter) return false
        return true
      }),
    [jobs, scopeFilter, categoryFilter],
  )

  const handleToggle = async (job: ScheduledJobView) => {
    const nextEnabled = !job.enabled
    setTogglingIds((prev) => new Set(prev).add(job.id))
    setJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, enabled: nextEnabled } : j)))

    try {
      const res = await fetch('/api/jobs-ops/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: job.id, enabled: nextEnabled }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, enabled: job.enabled } : j)))
        showToast('err', json?.message || `Toggle failed (HTTP ${res.status})`)
      } else {
        if (json.job) {
          setJobs((prev) => prev.map((j) => (j.id === job.id ? json.job : j)))
        }
        showToast('ok', `${job.name} ${nextEnabled ? 'enabled' : 'paused'}`)
      }
    } catch (err) {
      setJobs((prev) => prev.map((j) => (j.id === job.id ? { ...j, enabled: job.enabled } : j)))
      showToast('err', err instanceof Error ? err.message : 'Network error')
    } finally {
      setTogglingIds((prev) => {
        const next = new Set(prev)
        next.delete(job.id)
        return next
      })
    }
  }

  const handleScheduleChange = async (job: ScheduledJobView, intervalMinutes: number) => {
    setSchedulingIds((prev) => new Set(prev).add(job.id))
    try {
      const res = await fetch('/api/jobs-ops/schedule', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: job.id, intervalMinutes }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast('err', json?.message || `Schedule update failed (HTTP ${res.status})`)
      } else if (json.job) {
        setJobs((prev) => prev.map((j) => (j.id === job.id ? json.job : j)))
        showToast('ok', `${job.name} schedule set to ${json.job.scheduleLabel}`)
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Network error updating schedule')
    } finally {
      setSchedulingIds((prev) => {
        const next = new Set(prev)
        next.delete(job.id)
        return next
      })
    }
  }

  const handleRunNow = async (job: ScheduledJobView) => {
    setRunningIds((prev) => new Set(prev).add(job.id))
    try {
      const res = await fetch('/api/jobs-ops/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: job.id }),
      })
      const json = await res.json().catch(() => ({}))
      if (json.job) {
        setJobs((prev) => prev.map((j) => (j.id === job.id ? json.job : j)))
      }
      if (res.ok && json.ok) {
        const detailSummary = json?.job?.lastSummary ? ` — ${json.job.lastSummary}` : ''
        showToast(
          'ok',
          `${job.name} completed in ${formatDurationMs(json.job?.lastDurationMs)}${detailSummary}`,
        )
      } else {
        showToast('err', json?.job?.lastSummary || json?.message || `${job.name} returned an error`)
      }
      if (job.id === 'video-harvester' || job.isDynamic) {
        setHarvesterRefreshSignal((n) => n + 1)
      }
      if (selectedJobId === job.id) {
        void loadJobHistory(job.id)
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Network error triggering job')
    } finally {
      setRunningIds((prev) => {
        const next = new Set(prev)
        next.delete(job.id)
        return next
      })
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold">Scheduled Jobs Console</h1>
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                autoRunEnabled
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'border-border bg-muted text-muted-foreground'
              }`}
            >
              Payload Queue: {autoRunEnabled ? 'AutoRun Active' : 'Manual / Dev'}
            </span>
          </div>
          <p className="text-sm text-muted-foreground">
            Operational control deck over Payload&apos;s native Jobs Queue (<code>src/jobs/cronTasks.ts</code>) — inspect status, pause schedules, or trigger runs on demand.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isPlatformAdmin && (
            <Link
              href="/admin/collections/payload-jobs"
              className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
            >
              Payload Jobs Queue {failedQueueCount > 0 ? `(${failedQueueCount} failed)` : '↗'}
            </Link>
          )}
        </div>
        {toast && (
          <div
            className={`rounded-full px-3 py-1 text-xs font-medium ${
              toast.kind === 'ok'
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                : 'bg-destructive/15 text-destructive border border-destructive/30'
            }`}
          >
            {toast.text}
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">Registered Jobs</div>
          <div className="mt-1 text-2xl font-bold">{stats.total}</div>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">Enabled</div>
          <div className="mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            {stats.enabled}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">Last Run Healthy</div>
          <div className="mt-1 text-2xl font-bold text-sky-600 dark:text-sky-400">
            {stats.healthy}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-xs text-muted-foreground">Needs Attention</div>
          <div className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-400">
            {stats.errors}
          </div>
        </div>
      </div>

      {/* Scope Filter (Portal / Personal / Platform) + Add Automation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'all', label: 'All Scopes' },
              { key: 'portal', label: 'Portal Automations' },
              { key: 'user', label: 'Personal' },
              ...(isPlatformAdmin ? [{ key: 'platform' as const, label: 'Platform Ops' }] : []),
            ] as ReadonlyArray<{ key: 'all' | JobScope; label: string }>
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setScopeFilter(tab.key)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                scopeFilter === tab.key
                  ? 'bg-emerald-600 text-white'
                  : 'border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setAddOpen((v) => !v)}
          className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
        >
          {addOpen ? 'Cancel' : '+ Add Automation'}
        </button>
      </div>

      {/* Processor-Pattern Add Automation Form */}
      {addOpen && (
        <form
          onSubmit={(e) => void handleCreateAutomation(e)}
          className="rounded-lg border border-primary/40 bg-card p-4 space-y-3"
        >
          <div className="text-xs font-semibold text-foreground">
            Add Scheduled Automation (Processor Pattern)
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 text-xs">
              <label className="block font-medium text-muted-foreground">Processor Type</label>
              <select
                value={newProcType}
                onChange={(e) => {
                  const pt = e.target.value as ProcessorTypeId
                  setNewProcType(pt)
                  const def = JOB_PROCESSOR_TYPES.find((p) => p.processorType === pt)
                  if (def) setNewInterval(def.defaultIntervalMinutes)
                }}
                className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground"
              >
                {JOB_PROCESSOR_TYPES.map((p) => (
                  <option key={p.processorType} value={p.processorType}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1 text-xs">
              <label className="block font-medium text-muted-foreground">Automation Name</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. Paranormal Digest, Liked Videos"
                className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground"
              />
            </div>
            <div className="space-y-1 text-xs">
              <label className="block font-medium text-muted-foreground">Schedule</label>
              <select
                value={String(newInterval)}
                onChange={(e) => setNewInterval(Number(e.target.value))}
                className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs text-foreground"
              >
                {SCHEDULE_PRESETS.map((p) => (
                  <option key={p.id} value={String(p.intervalMinutes)}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[11px] text-muted-foreground">
              {JOB_PROCESSOR_TYPES.find((p) => p.processorType === newProcType)?.description}
            </p>
            <button
              type="submit"
              disabled={creating || !newName.trim()}
              className="shrink-0 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              {creating ? 'Creating…' : 'Create & Configure →'}
            </button>
          </div>
        </form>
      )}

      {/* Category Filter */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { key: 'all', label: 'All Jobs' },
            { key: 'ops', label: 'Platform Ops' },
            { key: 'comms', label: 'Comms & CRM' },
            { key: 'content', label: 'Content Sync' },
            { key: 'commerce', label: 'Commerce & Events' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setCategoryFilter(tab.key)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              categoryFilter === tab.key
                ? 'bg-primary text-primary-foreground'
                : 'border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Jobs List */}
      <div className="space-y-3">
        {visibleJobs.map((job) => {
          const isRunning = runningIds.has(job.id)
          const isToggling = togglingIds.has(job.id)
          const isScheduling = schedulingIds.has(job.id)
          const cat = CATEGORY_META[job.category]
          const scopeMeta = SCOPE_META[getJobScope(job)]
          const statusBadge =
            job.lastStatus === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
              : job.lastStatus === 'error'
                ? 'border-destructive/30 bg-destructive/10 text-destructive'
                : 'border-border bg-muted text-muted-foreground'

          return (
            <div
              key={job.id}
              className="rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary/40"
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openJobDetail(job)}
                      className="text-left text-sm font-semibold text-foreground hover:text-primary hover:underline"
                    >
                      {job.name}
                    </button>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${scopeMeta.pill}`}>
                      {scopeMeta.label}
                    </span>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${cat.pill}`}>
                      {cat.label}
                    </span>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase ${statusBadge}`}>
                      {job.lastStatus === 'ok' ? '● Healthy' : job.lastStatus === 'error' ? '▲ Error' : '○ Idle'}
                    </span>
                    <span className="rounded bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {job.scheduleLabel}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">{job.description}</p>
                  <div className="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-muted-foreground">
                    <span className="font-mono">
                      {job.method} {job.endpointPath}
                    </span>
                    <span>·</span>
                    <span>
                      Last run:{' '}
                      {job.lastRunAt ? new Date(job.lastRunAt).toLocaleString() : 'Never'}
                    </span>
                    <span>·</span>
                    <span>Duration: {formatDurationMs(job.lastDurationMs)}</span>
                    <span>·</span>
                    <span>Runs: {job.runCount}</span>
                  </div>
                  {job.lastSummary && (
                    <div className="mt-2 rounded bg-muted/50 px-2.5 py-1.5 font-mono text-[11px] text-foreground/90">
                      {job.lastSummary}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor={`schedule-${job.id}`}>
                    Schedule cadence for {job.name}
                  </label>
                  <select
                    id={`schedule-${job.id}`}
                    disabled={isScheduling}
                    value={String(job.effectiveIntervalMinutes)}
                    onChange={(e) => {
                      const mins = Number(e.target.value)
                      if (Number.isFinite(mins) && mins > 0) {
                        void handleScheduleChange(job, mins)
                      }
                    }}
                    className={`rounded-md border px-2 py-1.5 text-xs font-medium bg-background text-foreground transition-colors focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-50 ${
                      job.isCustomSchedule ? 'border-primary/50 text-primary' : 'border-border'
                    }`}
                    title={
                      job.isCustomSchedule
                        ? `Custom cadence (default: ${job.defaultIntervalMinutes} min)`
                        : 'Change job cadence'
                    }
                  >
                    {!SCHEDULE_PRESETS.some((p) => p.intervalMinutes === job.effectiveIntervalMinutes) && (
                      <option value={String(job.effectiveIntervalMinutes)}>
                        {job.scheduleLabel}
                      </option>
                    )}
                    {SCHEDULE_PRESETS.map((preset) => (
                      <option key={preset.id} value={String(preset.intervalMinutes)}>
                        {preset.label}
                        {preset.intervalMinutes === job.defaultIntervalMinutes ? ' (default)' : ''}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={isToggling}
                    onClick={() => handleToggle(job)}
                    className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      job.enabled
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20'
                        : 'border-border bg-muted text-muted-foreground hover:bg-muted/80'
                    }`}
                  >
                    {job.enabled ? 'Enabled' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openJobDetail(job, job.configSpec ? 'configure' : 'scheduler')}
                    className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                  >
                    {job.configSpec ? '⚙ Configure' : 'Logs & Details'}
                  </button>
                  {job.isDynamic && (
                    <button
                      type="button"
                      disabled={deletingIds.has(job.id)}
                      onClick={() => void handleDeleteAutomation(job)}
                      className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/20 disabled:opacity-50"
                      title="Delete this custom automation"
                    >
                      {deletingIds.has(job.id) ? '…' : 'Delete'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isRunning}
                    onClick={() => handleRunNow(job)}
                    className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                  >
                    {isRunning ? 'Running…' : '▶ Run Now'}
                  </button>
                </div>
              </div>
            </div>
          )
        })}
      </div>

      {/* Job Detail & Filtered Logs Slide-Over Drawer */}
      {selectedJob && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[1px]"
          onClick={() => setSelectedJobId(null)}
        >
          <div
            className="flex h-full w-full max-w-2xl flex-col border-l border-border bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="flex items-start justify-between gap-3 border-b border-border p-5">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-foreground">{selectedJob.name}</h2>
                  <span className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                    {selectedJob.id}
                  </span>
                  {selectedJob.quietOnNoop && (
                    <span className="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[10px] text-muted-foreground">
                      quietOnNoop
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{selectedJob.description}</p>
                <div className="font-mono text-[11px] text-muted-foreground">
                  {selectedJob.method} {selectedJob.endpointPath}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedJobId(null)}
                className="rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                ✕ Close
              </button>
            </div>

            {/* Enhanced Controls Deck */}
            <div className="space-y-3 border-b border-border bg-muted/20 p-4">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
                <div className="rounded border border-border bg-background p-2">
                  <div className="text-[10px] uppercase text-muted-foreground">Status</div>
                  <div className="mt-0.5 font-semibold">
                    {selectedJob.enabled ? 'Enabled' : 'Paused'} · {selectedJob.lastStatus.toUpperCase()}
                  </div>
                </div>
                <div className="rounded border border-border bg-background p-2">
                  <div className="text-[10px] uppercase text-muted-foreground">Total Runs</div>
                  <div className="mt-0.5 font-semibold">{selectedJob.runCount}</div>
                </div>
                <div className="rounded border border-border bg-background p-2">
                  <div className="text-[10px] uppercase text-muted-foreground">Last Duration</div>
                  <div className="mt-0.5 font-semibold">{formatDurationMs(selectedJob.lastDurationMs)}</div>
                </div>
                <div className="rounded border border-border bg-background p-2">
                  <div className="text-[10px] uppercase text-muted-foreground">Last Run By</div>
                  <div className="mt-0.5 truncate font-semibold">{selectedJob.lastRunBy || '—'}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={togglingIds.has(selectedJob.id)}
                  onClick={() => void handleToggle(selectedJob)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
                    selectedJob.enabled
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'border-border bg-muted text-muted-foreground'
                  }`}
                >
                  {selectedJob.enabled ? '● Enabled (Click to Pause)' : '○ Paused (Click to Enable)'}
                </button>

                <button
                  type="button"
                  disabled={runningIds.has(selectedJob.id)}
                  onClick={() => void handleRunNow(selectedJob)}
                  className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  {runningIds.has(selectedJob.id) ? 'Running…' : '▶ Run Now'}
                </button>

                <button
                  type="button"
                  disabled={historyLoading}
                  onClick={() => void loadJobHistory(selectedJob.id)}
                  className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs hover:bg-muted disabled:opacity-50"
                >
                  {historyLoading ? 'Refreshing…' : '↻ Refresh Logs'}
                </button>
              </div>

              {/* YouTube Studio OAuth Connection & Reauthorize Panel */}
              {(selectedJob.id === 'youtube-poll' || selectedJob.id === 'video-harvester') && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-background p-2.5 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 font-medium">
                      <span
                        className={`inline-block h-2 w-2 rounded-full ${
                          youtubeStatus?.connected ? 'bg-emerald-500' : 'bg-amber-500'
                        }`}
                      />
                      <span>
                        YouTube OAuth:{' '}
                        {youtubeStatus?.connected
                          ? youtubeStatus.channelTitle || 'Connected'
                          : 'Not connected'}
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-muted-foreground">
                      {youtubeStatus?.connected
                        ? `${youtubeStatus.connectedEmail || 'Authorized'}${youtubeStatus.channelId ? ` · ${youtubeStatus.channelId}` : ''}${
                            selectedJob.id === 'youtube-poll'
                              ? ' · Own-channel sync & optional 2-way write-back'
                              : ' · Read-only Liked Videos & playlist feed'
                          }`
                        : selectedJob.id === 'youtube-poll'
                          ? 'Authorize your own YouTube channel to enable 2-way title, chapter & thumbnail overlay write-back.'
                          : 'Authorize YouTube to pull your Liked Videos feed (read-only — never writes back to third-party channels).'}
                    </div>
                  </div>
                  <a
                    href={youtubeOAuthHref}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      youtubeStatus?.connected
                        ? 'border border-border bg-muted/60 text-foreground hover:bg-muted'
                        : 'bg-red-600 text-white hover:bg-red-500'
                    }`}
                  >
                    {youtubeStatus?.connected ? '↻ Reauthorize / Switch YouTube' : '▶ Connect YouTube'}
                  </a>
                </div>
              )}

              {/* Custom Cadence Editor */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-xs text-muted-foreground">Custom interval (min):</span>
                <input
                  type="number"
                  min={5}
                  max={43200}
                  value={customMinutes}
                  onChange={(e) => setCustomMinutes(e.target.value)}
                  className="w-24 rounded-md border border-border bg-background px-2 py-1 text-xs"
                />
                <button
                  type="button"
                  disabled={schedulingIds.has(selectedJob.id)}
                  onClick={() => {
                    const mins = Number(customMinutes)
                    if (Number.isFinite(mins) && mins >= 5) {
                      void handleScheduleChange(selectedJob, mins)
                    } else {
                      showToast('err', 'Interval must be at least 5 minutes.')
                    }
                  }}
                  className="rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium hover:bg-muted"
                >
                  Apply
                </button>
                {selectedJob.isCustomSchedule && (
                  <button
                    type="button"
                    disabled={schedulingIds.has(selectedJob.id)}
                    onClick={() => {
                      setCustomMinutes(String(selectedJob.defaultIntervalMinutes))
                      void handleScheduleChange(selectedJob, selectedJob.defaultIntervalMinutes)
                    }}
                    className="rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground hover:text-foreground"
                  >
                    Reset Default ({selectedJob.defaultIntervalMinutes}m)
                  </button>
                )}
              </div>
            </div>

            {/* Filtered Log & Configure Tabs */}
            <div className="flex flex-wrap border-b border-border px-4">
              {([
                ...(selectedJob.configSpec ? ([['configure', '⚙ Configure']] as const) : []),
                ['scheduler', `AI Bus #scheduler (${history?.schedulerMessages.length ?? 0})`],
                ['errors', `Error Logs (${history?.errorLogs.length ?? 0})`],
                ['queue', `Payload Queue (${history?.payloadJobs.length ?? 0})`],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDetailTab(key)}
                  className={`border-b-2 px-3 py-2.5 text-xs font-medium transition-colors ${
                    detailTab === key
                      ? 'border-primary text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Filtered Log & Configure Content */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {detailTab === 'configure' && selectedJob.configSpec ? (
                selectedJob.configSpec.mode === 'custom' &&
                selectedJob.configSpec.customPanel === 'video-harvester' ? (
                  <VideoHarvesterPanel
                    tenantId={Number(tenantId || 1)}
                    initialProfileId={selectedJob.profileId}
                    refreshSignal={harvesterRefreshSignal}
                    onHarvestComplete={(receipt) => {
                      setJobs((prev) =>
                        prev.map((j) =>
                          j.id === selectedJob.id
                            ? {
                                ...j,
                                lastRunAt: receipt.runAt,
                                lastStatus: receipt.status === 'FAILED' ? 'error' : 'ok',
                                lastSummary: receipt.summary,
                                runCount: j.runCount + 1,
                              }
                            : j,
                        ),
                      )
                      showToast(
                        receipt.status === 'FAILED' ? 'err' : 'ok',
                        `${selectedJob.name}: ${receipt.summary}`,
                      )
                    }}
                  />
                ) : (
                  <GenericJobConfigForm
                    jobId={selectedJob.id}
                    fields={selectedJob.configSpec.fields || []}
                    onSaved={(msg) => showToast('ok', msg)}
                  />
                )
              ) : historyLoading && !history ? (
                <p className="text-xs text-muted-foreground">Loading filtered logs…</p>
              ) : detailTab === 'scheduler' ? (
                history?.schedulerMessages.length ? (
                  history.schedulerMessages.map((m) => (
                    <div key={String(m.id)} className="rounded-md border border-border bg-background p-3 text-xs">
                      <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>{m.createdAt ? new Date(m.createdAt).toLocaleString() : ''}</span>
                        {m.durationMs != null && <span>{formatDurationMs(m.durationMs)}</span>}
                      </div>
                      <div className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-foreground">
                        {m.text}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No AI Bus <code>#scheduler</code> reports recorded for this task yet.
                    {selectedJob.quietOnNoop ? ' (Zero-work ticks are silenced by quietOnNoop.)' : ''}
                  </p>
                )
              ) : detailTab === 'errors' ? (
                history?.errorLogs.length ? (
                  history.errorLogs.map((e) => (
                    <div key={String(e.id)} className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-xs">
                      <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                        <span className="font-mono text-destructive">{e.source}</span>
                        <span>{e.createdAt ? new Date(e.createdAt).toLocaleString() : ''}</span>
                      </div>
                      <div className="font-medium text-foreground">{e.message}</div>
                      {e.details && (
                        <details className="mt-1.5">
                          <summary className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground">
                            Stack / Details
                          </summary>
                          <pre className="mt-1 max-h-40 overflow-auto rounded bg-muted/60 p-2 text-[10px]">
                            {e.details}
                          </pre>
                        </details>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">No error logs recorded for this task. All clear!</p>
                )
              ) : history?.payloadJobs.length ? (
                history.payloadJobs.map((j) => (
                  <div key={String(j.id)} className="rounded-md border border-border bg-background p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-medium">
                        Job #{j.id} · {j.taskSlug}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          j.hasError
                            ? 'bg-destructive/15 text-destructive'
                            : j.completedAt
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {j.hasError ? 'FAILED' : j.completedAt ? 'COMPLETED' : 'QUEUED'}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-muted-foreground">
                      Created: {j.createdAt ? new Date(j.createdAt).toLocaleString() : '—'}
                      {j.completedAt ? ` · Completed: ${new Date(j.completedAt).toLocaleString()}` : ''}
                      {typeof j.totalTried === 'number' ? ` · Attempts: ${j.totalTried}` : ''}
                    </div>
                    {j.errorMessage && (
                      <div className="mt-1.5 rounded bg-destructive/10 p-2 font-mono text-[11px] text-destructive">
                        {j.errorMessage}
                      </div>
                    )}
                  </div>
                ))
              ) : (
                <p className="text-xs text-muted-foreground">No Payload queue rows found for this task.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
