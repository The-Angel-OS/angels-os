/**
 * Oqtane Management Suite #21.3 — Scheduled Jobs Registry & Pure Helpers.
 *
 * Canonical catalog of Angel OS recurring background jobs, paired with pure
 * state-merging helpers so the Scheduled Jobs Console (/dashboard/admin/jobs)
 * and its API endpoints stay deterministic and unit-testable with zero DB
 * migrations (state persisted via SettingService).
 */

export type JobCategory = 'content' | 'comms' | 'ops' | 'commerce'
export type JobRunStatus = 'idle' | 'ok' | 'error'

export interface ScheduledJobDef {
  id: string
  name: string
  description: string
  category: JobCategory
  scheduleLabel: string
  endpointPath: string
  method: 'GET' | 'POST'
  defaultEnabled: boolean
}

export interface ScheduledJobState {
  enabled: boolean
  lastRunAt: string | null
  lastStatus: JobRunStatus
  lastDurationMs: number | null
  lastSummary: string | null
  runCount: number
  lastRunBy: string | null
}

export interface ScheduledJobView extends ScheduledJobDef, ScheduledJobState {}

export const SCHEDULED_JOBS_REGISTRY: readonly ScheduledJobDef[] = [
  {
    id: 'sequence-tick',
    name: 'CRM Drip Sequences',
    description: 'Dispatches due email drip steps for active contact enrollments.',
    category: 'comms',
    scheduleLabel: 'Every 15 min',
    endpointPath: '/api/sequence-ops/tick',
    method: 'POST',
    defaultEnabled: true,
  },
  {
    id: 'youtube-poll',
    name: 'YouTube Channel Poller',
    description: 'Polls connected YouTube channels for new uploads and mirrors them into Posts.',
    category: 'content',
    scheduleLabel: 'Every 30 min',
    endpointPath: '/api/youtube/poll',
    method: 'GET',
    defaultEnabled: true,
  },
  {
    id: 'email-poll',
    name: 'Inbound Email Poller',
    description: 'Ingests inbound replies from configured email connectors into Spaces & CRM.',
    category: 'comms',
    scheduleLabel: 'Every 10 min',
    endpointPath: '/api/email/poll',
    method: 'GET',
    defaultEnabled: true,
  },
  {
    id: 'connector-health-cron',
    name: 'Connector Health Watchdog',
    description: 'Verifies OAuth tokens and webhook liveness across active portal connectors.',
    category: 'ops',
    scheduleLabel: 'Hourly',
    endpointPath: '/api/connector-ops/health',
    method: 'GET',
    defaultEnabled: true,
  },
  {
    id: 'events-complete-cron',
    name: 'Past Events Auto-Complete',
    description: 'Transitions ended upcoming/live events to completed status automatically.',
    category: 'commerce',
    scheduleLabel: 'Hourly',
    endpointPath: '/api/event-ops/complete',
    method: 'GET',
    defaultEnabled: true,
  },
  {
    id: 'heal-stalled-messages',
    name: 'LEO Stalled Turn Watchdog',
    description: 'Detects and heals stalled LEO placeholder messages whose worker turn timed out.',
    category: 'ops',
    scheduleLabel: 'Every 5 min',
    endpointPath: '/api/message-ops/heal-stalled',
    method: 'GET',
    defaultEnabled: true,
  },
  {
    id: 'federation-heartbeat',
    name: 'Federation Heartbeat',
    description: 'Publishes mesh heartbeat and syncs active federation peer health.',
    category: 'ops',
    scheduleLabel: 'Every 5 min',
    endpointPath: '/api/federation/heartbeat-cron',
    method: 'GET',
    defaultEnabled: true,
  },
  {
    id: 'notifications-poll',
    name: 'Notifications Poller',
    description: 'Processes pending notification digests and delivery queues.',
    category: 'comms',
    scheduleLabel: 'Every 5 min',
    endpointPath: '/api/notifications/poll',
    method: 'GET',
    defaultEnabled: true,
  },
  {
    id: 'verify-onboarding',
    name: 'Onboarding Verifier',
    description: 'Daily verification sweep ensuring newly provisioned portals have intact spaces & nav.',
    category: 'ops',
    scheduleLabel: 'Daily 03:00 UTC',
    endpointPath: '/api/provision-ops/verify-onboarding?all=1',
    method: 'GET',
    defaultEnabled: true,
  },
  {
    id: 'solvency-briefing',
    name: 'Daily Solvency Briefing',
    description: 'Compiles daily platform revenue, fee, and cost solvency telemetry.',
    category: 'commerce',
    scheduleLabel: 'Daily 13:00 UTC',
    endpointPath: '/api/solvency-ops/briefing',
    method: 'GET',
    defaultEnabled: true,
  },
  {
    id: 'log-consolidate',
    name: 'Hippocampus Log Consolidation',
    description: 'Nightly log triage keeping unresolved errors and compacting routine noise.',
    category: 'ops',
    scheduleLabel: 'Daily 03:30 UTC',
    endpointPath: '/api/log-ops/consolidate',
    method: 'GET',
    defaultEnabled: true,
  },
] as const

export function getScheduledJobDef(jobId: string): ScheduledJobDef | undefined {
  return SCHEDULED_JOBS_REGISTRY.find((j) => j.id === jobId)
}

export function defaultJobState(def: ScheduledJobDef): ScheduledJobState {
  return {
    enabled: def.defaultEnabled,
    lastRunAt: null,
    lastStatus: 'idle',
    lastDurationMs: null,
    lastSummary: null,
    runCount: 0,
    lastRunBy: null,
  }
}

export function parseJobState(raw: string | undefined, def: ScheduledJobDef): ScheduledJobState {
  const base = defaultJobState(def)
  if (!raw) return base
  try {
    const parsed = JSON.parse(raw) as Partial<ScheduledJobState>
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : base.enabled,
      lastRunAt: typeof parsed.lastRunAt === 'string' ? parsed.lastRunAt : null,
      lastStatus:
        parsed.lastStatus === 'ok' || parsed.lastStatus === 'error' || parsed.lastStatus === 'idle'
          ? parsed.lastStatus
          : 'idle',
      lastDurationMs: typeof parsed.lastDurationMs === 'number' ? parsed.lastDurationMs : null,
      lastSummary: typeof parsed.lastSummary === 'string' ? parsed.lastSummary : null,
      runCount: typeof parsed.runCount === 'number' && parsed.runCount >= 0 ? parsed.runCount : 0,
      lastRunBy: typeof parsed.lastRunBy === 'string' ? parsed.lastRunBy : null,
    }
  } catch {
    return base
  }
}

export function mergeJobStates(
  savedSettings: Record<string, string>,
  registry: readonly ScheduledJobDef[] = SCHEDULED_JOBS_REGISTRY,
): ScheduledJobView[] {
  return registry.map((def) => ({
    ...def,
    ...parseJobState(savedSettings[`job:${def.id}`], def),
  }))
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '—'
  if (ms < 1000) return `${Math.round(ms)}ms`
  return `${(ms / 1000).toFixed(2)}s`
}

export function summarizeJobResponse(status: number, bodyText: string): string {
  const trimmed = bodyText.trim()
  if (!trimmed) return `HTTP ${status}`
  try {
    const json = JSON.parse(trimmed) as Record<string, unknown>
    if (typeof json.message === 'string') return `HTTP ${status}: ${json.message}`.slice(0, 240)
    if (typeof json.summary === 'string') return `HTTP ${status}: ${json.summary}`.slice(0, 240)
    const compact = Object.entries(json)
      .slice(0, 5)
      .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
      .join(', ')
    return `HTTP ${status}${compact ? ` · ${compact}` : ''}`.slice(0, 240)
  } catch {
    return `HTTP ${status}: ${trimmed}`.slice(0, 240)
  }
}
