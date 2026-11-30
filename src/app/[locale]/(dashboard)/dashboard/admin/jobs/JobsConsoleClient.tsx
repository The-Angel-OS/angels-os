'use client'

import React, { useMemo, useState } from 'react'
import Link from 'next/link'
import {
  formatDurationMs,
  SCHEDULE_PRESETS,
  type JobCategory,
  type ScheduledJobView,
} from '@/utilities/scheduledJobs'

interface JobsConsoleClientProps {
  initialJobs: ScheduledJobView[]
  failedQueueCount?: number
  autoRunEnabled?: boolean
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
}: JobsConsoleClientProps) {
  const [jobs, setJobs] = useState<ScheduledJobView[]>(initialJobs)
  const [categoryFilter, setCategoryFilter] = useState<'all' | JobCategory>('all')
  const [runningIds, setRunningIds] = useState<Set<string>>(new Set())
  const [togglingIds, setTogglingIds] = useState<Set<string>>(new Set())
  const [schedulingIds, setSchedulingIds] = useState<Set<string>>(new Set())
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text })
    setTimeout(() => setToast((prev) => (prev?.text === text ? null : prev)), 4000)
  }

  const stats = useMemo(() => {
    const total = jobs.length
    const enabled = jobs.filter((j) => j.enabled).length
    const healthy = jobs.filter((j) => j.lastStatus === 'ok').length
    const errors = jobs.filter((j) => j.lastStatus === 'error').length
    return { total, enabled, healthy, errors }
  }, [jobs])

  const visibleJobs = useMemo(
    () => (categoryFilter === 'all' ? jobs : jobs.filter((j) => j.category === categoryFilter)),
    [jobs, categoryFilter],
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
        showToast('ok', `${job.name} completed in ${formatDurationMs(json.job?.lastDurationMs)}`)
      } else {
        showToast('err', json?.job?.lastSummary || json?.message || `${job.name} returned an error`)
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
          <Link
            href="/admin/collections/payload-jobs"
            className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
          >
            Payload Jobs Queue {failedQueueCount > 0 ? `(${failedQueueCount} failed)` : '↗'}
          </Link>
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
                    <h3 className="text-sm font-semibold text-foreground">{job.name}</h3>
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
    </div>
  )
}
