'use client'

import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'

interface SequenceStep {
  delayHours: number
  subject: string
  body: string
}

interface EnrollmentRow {
  id: number | string
  name: string
  email: string
  status: string
  stoppedReason: string | null
  currentStep: number
  lastSentAt: string | null
  nextSendAt: string | null
}

interface SequenceSummary {
  id: number | string
  name: string
  trigger: string
  isActive: boolean
  stopOnPurchase: boolean
  steps: SequenceStep[]
  counts: {
    active: number
    completed: number
    stopped: number
    total: number
  }
  recent: EnrollmentRow[]
}

interface SequenceStatusPayload {
  ok: boolean
  tenantId: number
  today: string
  sentToday: number
  dailyCap: number
  remainingToday: number
  betaJoinedCount?: number
  betaGoal?: number
  sequences: SequenceSummary[]
}

export function SequencesConsoleClient() {
  const [data, setData] = useState<SequenceStatusPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<number | string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/sequence-ops/status', { credentials: 'include' })
      const json = (await res.json()) as SequenceStatusPayload & { error?: string }
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`)
      }
      setData(json)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function handleToggle(seq: SequenceSummary) {
    setBusyKey(`toggle-${seq.id}`)
    setNotice(null)
    setError(null)
    try {
      const res = await fetch('/api/sequence-ops/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ sequenceId: seq.id, isActive: !seq.isActive }),
      })
      const json = (await res.json()) as { ok?: boolean; error?: string }
      if (!res.ok || !json.ok) throw new Error(json.error || `HTTP ${res.status}`)
      setNotice(
        !seq.isActive
          ? `Resumed "${seq.name}" — the scheduler will pace sends at up to ${data?.dailyCap ?? 40}/day.`
          : `Paused "${seq.name}" — active enrollments are preserved.`,
      )
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleTestSend(seq: SequenceSummary, stepIndex = 0) {
    setBusyKey(`test-${seq.id}-${stepIndex}`)
    setNotice(null)
    setError(null)
    try {
      const res = await fetch('/api/sequence-ops/test-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ sequenceId: seq.id, stepIndex }),
      })
      const json = (await res.json()) as { ok?: boolean; sentTo?: string; error?: string }
      if (!res.ok || !json.ok) throw new Error(json.error || `HTTP ${res.status}`)
      setNotice(`Sent Step ${stepIndex + 1} preview email to ${json.sentTo}.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleRunNow() {
    setBusyKey('run-now')
    setNotice(null)
    setError(null)
    try {
      const res = await fetch('/api/sequence-ops/run-now', {
        method: 'POST',
        credentials: 'include',
      })
      const json = (await res.json()) as {
        ok?: boolean
        sent?: number
        skippedPaused?: number
        capped?: number
        failed?: number
        error?: string
      }
      if (!res.ok || !json.ok) throw new Error(json.error || `HTTP ${res.status}`)
      setNotice(
        `Manual tick complete: sent=${json.sent ?? 0}, skippedPaused=${json.skippedPaused ?? 0}, dailyCapped=${json.capped ?? 0}, failed=${json.failed ?? 0}.`,
      )
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusyKey(null)
    }
  }

  const pct = data ? Math.min(100, Math.round((data.sentToday / Math.max(1, data.dailyCap)) * 100)) : 0

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Drip Sequences Console</h1>
          <p className="text-sm text-muted-foreground">
            Track multi-step email drips, warmup pacing, and enrollment progress alongside the automated scheduler.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/dashboard/admin/contacts"
            className="rounded-md border border-border bg-card px-3 py-2 text-xs font-medium hover:bg-muted"
          >
            ← Contacts
          </Link>
          <Link
            href="/dashboard/admin/jobs"
            className="rounded-md border border-border bg-card px-3 py-2 text-xs font-medium hover:bg-muted"
          >
            Scheduled Jobs
          </Link>
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={() => void handleRunNow()}
            className="rounded-md bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {busyKey === 'run-now' ? 'Running Tick…' : '▶ Run Paced Tick Now'}
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-200">
          {error}
        </div>
      )}

      {/* Daily Warmup Pacing + Google Play 12-Tester Beta Goal */}
      {data && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-border bg-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Daily Warmup Pacing ({data.today} UTC)
                </div>
                <div className="mt-1 text-lg font-bold">
                  {data.sentToday} / {data.dailyCap} emails sent today
                  <span className="ml-2 text-xs font-normal text-muted-foreground">
                    ({data.remainingToday} remaining)
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void load()}
                className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-muted"
              >
                ↻ Refresh
              </button>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full transition-all ${pct >= 100 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                style={{ width: `${Math.max(2, pct)}%` }}
              />
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-5 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Google Play Closed Beta Conversions (Auto-Tracked)
            </div>
            <div className="mt-1 text-lg font-bold">
              {data.betaJoinedCount ?? 0} / {data.betaGoal ?? 12} beta testers joined
              <span className="ml-2 text-xs font-normal text-muted-foreground">
                (auto-stops follow-up nudges on signup/login)
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-blue-500 transition-all"
                style={{
                  width: `${Math.min(100, Math.max(2, Math.round(((data.betaJoinedCount ?? 0) / Math.max(1, data.betaGoal ?? 12)) * 100)))}%`,
                }}
              />
            </div>
          </div>
        </div>
      )}

      {loading && !data ? (
        <div className="rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          Loading sequences…
        </div>
      ) : !data || data.sequences.length === 0 ? (
        <div className="rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          No email sequences found for this portal yet.
        </div>
      ) : (
        <div className="space-y-4">
          {data.sequences.map((seq) => {
            const estDays = Math.ceil(seq.counts.active / Math.max(1, data.dailyCap))
            const isExpanded = expandedId === seq.id
            return (
              <div key={String(seq.id)} className="rounded-lg border border-border bg-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-semibold">{seq.name}</h2>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          seq.isActive
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {seq.isActive ? 'ACTIVE' : 'PAUSED'}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {seq.steps.length} steps · Trigger: {seq.trigger} · Est. ~{estDays} day
                      {estDays === 1 ? '' : 's'} at {data.dailyCap}/day for current queue
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() => void handleTestSend(seq, 0)}
                      className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
                    >
                      {busyKey === `test-${seq.id}-0` ? 'Sending…' : '✉ Send Test to Me'}
                    </button>
                    <button
                      type="button"
                      disabled={busyKey !== null}
                      onClick={() => void handleToggle(seq)}
                      className={`rounded-md px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50 ${
                        seq.isActive
                          ? 'border border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-200'
                          : 'bg-emerald-600 text-white hover:bg-emerald-700'
                      }`}
                    >
                      {busyKey === `toggle-${seq.id}`
                        ? 'Updating…'
                        : seq.isActive
                          ? '⏸ Pause Sequence'
                          : '▶ Activate Sequence'}
                    </button>
                    <Link
                      href={`/admin/collections/sequences/${seq.id}`}
                      className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
                    >
                      Edit Steps ↗
                    </Link>
                  </div>
                </div>

                {/* Funnel Metrics */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-md border border-border/70 bg-muted/30 p-3">
                    <div className="text-xs text-muted-foreground">Total Enrolled</div>
                    <div className="mt-1 text-xl font-bold">{seq.counts.total}</div>
                  </div>
                  <div className="rounded-md border border-border/70 bg-muted/30 p-3">
                    <div className="text-xs text-muted-foreground">Active / Queued</div>
                    <div className="mt-1 text-xl font-bold text-blue-600 dark:text-blue-400">
                      {seq.counts.active}
                    </div>
                  </div>
                  <div className="rounded-md border border-border/70 bg-muted/30 p-3">
                    <div className="text-xs text-muted-foreground">Completed</div>
                    <div className="mt-1 text-xl font-bold text-emerald-600 dark:text-emerald-400">
                      {seq.counts.completed}
                    </div>
                  </div>
                  <div className="rounded-md border border-border/70 bg-muted/30 p-3">
                    <div className="text-xs text-muted-foreground">Stopped / Unsub</div>
                    <div className="mt-1 text-xl font-bold text-amber-600 dark:text-amber-400">
                      {seq.counts.stopped}
                    </div>
                  </div>
                </div>

                {/* Steps Summary */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Sequence Steps
                  </div>
                  <div className="grid gap-2 md:grid-cols-2">
                    {seq.steps.map((st, idx) => (
                      <div
                        key={idx}
                        className="rounded-md border border-border/70 bg-background p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">
                            Step {idx + 1} · Day {Math.round((st.delayHours || 0) / 24)} ({st.delayHours}h)
                          </span>
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => void handleTestSend(seq, idx)}
                            className="text-[11px] text-primary hover:underline disabled:opacity-50"
                          >
                            Test Step {idx + 1}
                          </button>
                        </div>
                        <div className="font-medium text-foreground">{st.subject}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Toggle Recent Enrollments */}
                <div>
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : seq.id)}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    {isExpanded ? '▾ Hide recent enrollments' : `▸ Show recent enrollments (${seq.recent.length})`}
                  </button>
                  {isExpanded && seq.recent.length > 0 && (
                    <div className="mt-3 overflow-x-auto rounded-md border border-border">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-border bg-muted/40 text-muted-foreground">
                          <tr>
                            <th className="px-3 py-2">Contact</th>
                            <th className="px-3 py-2">Step</th>
                            <th className="px-3 py-2">Status</th>
                            <th className="px-3 py-2">Last Sent</th>
                            <th className="px-3 py-2">Next Due</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {seq.recent.map((r) => (
                            <tr key={String(r.id)}>
                              <td className="px-3 py-2">
                                <div className="font-medium">{r.name || '—'}</div>
                                <div className="text-[11px] text-muted-foreground">{r.email}</div>
                              </td>
                              <td className="px-3 py-2">Step {r.currentStep + 1}</td>
                              <td className="px-3 py-2">
                                {r.status}
                                {r.stoppedReason ? ` (${r.stoppedReason})` : ''}
                              </td>
                              <td className="px-3 py-2 text-muted-foreground">
                                {r.lastSentAt ? new Date(r.lastSentAt).toLocaleString() : 'Not yet'}
                              </td>
                              <td className="px-3 py-2 text-muted-foreground">
                                {r.nextSendAt ? new Date(r.nextSendAt).toLocaleString() : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
