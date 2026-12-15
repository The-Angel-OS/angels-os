/**
 * Oqtane Management Suite #21.3 — Scheduled Jobs Registry & Pure Helpers.
 *
 * Canonical catalog of Angel OS recurring background jobs, paired with pure
 * state-merging helpers so the Scheduled Jobs Console (/dashboard/admin/jobs)
 * and its API endpoints stay deterministic and unit-testable with zero DB
 * migrations (state persisted via SettingService).
 */

export type JobCategory = 'content' | 'comms' | 'ops' | 'commerce'
export type JobScope = 'platform' | 'portal' | 'user'
export type JobRunStatus = 'idle' | 'ok' | 'error'
export type ProcessorTypeId = 'daily-digest' | 'liked-videos-harvest' | 'youtube-channel-sync'

export interface JobProcessorDef {
  processorType: ProcessorTypeId
  label: string
  description: string
  category: JobCategory
  scope: JobScope
  multiInstance: boolean
  defaultIntervalMinutes: number
  customPanel: 'video-harvester'
}

export interface DynamicScheduledJobInstance {
  id: string
  processorType: ProcessorTypeId
  name: string
  description: string
  scope: JobScope
  tenantId: number
  profileId: string
  enabled: boolean
  intervalMinutes: number | null
  lastRunAt: string | null
  lastStatus: JobRunStatus
  lastDurationMs: number | null
  lastSummary: string | null
  runCount: number
  lastRunBy: string | null
  createdAt: string
}

export const JOB_PROCESSOR_TYPES: readonly JobProcessorDef[] = [
  {
    processorType: 'daily-digest',
    label: 'Daily Digest Harvester',
    description:
      'AI-filtered YouTube channels & topic queries refined into a Daily Digest post, searchable transcripts, and category card feed.',
    category: 'content',
    scope: 'portal',
    multiInstance: true,
    defaultIntervalMinutes: 1440,
    customPanel: 'video-harvester',
  },
  {
    processorType: 'liked-videos-harvest',
    label: 'Liked Videos & Queue Digest',
    description:
      'Refines your YouTube Liked Videos (myRating=like) & Queue playlist into daily summaries, trend metrics, and clip pointers.',
    category: 'content',
    scope: 'user',
    multiInstance: true,
    defaultIntervalMinutes: 1440,
    customPanel: 'video-harvester',
  },
  {
    processorType: 'youtube-channel-sync',
    label: 'YouTube Channel Feed',
    description:
      'Dedicated channel feed mirroring uploads into a target Posts category with optional AI title & thumbnail overlay write-back.',
    category: 'content',
    scope: 'portal',
    multiInstance: true,
    defaultIntervalMinutes: 720,
    customPanel: 'video-harvester',
  },
] as const

export function getJobProcessorDef(type: string): JobProcessorDef | undefined {
  return JOB_PROCESSOR_TYPES.find((p) => p.processorType === type)
}

export function isDynamicJobId(jobId: string): boolean {
  return jobId.startsWith('inst:')
}

export interface SchedulePreset {
  id: string
  label: string
  intervalMinutes: number
}

export const SCHEDULE_PRESETS: readonly SchedulePreset[] = [
  { id: '5m', label: 'Every 5 min', intervalMinutes: 5 },
  { id: '10m', label: 'Every 10 min', intervalMinutes: 10 },
  { id: '15m', label: 'Every 15 min', intervalMinutes: 15 },
  { id: '30m', label: 'Every 30 min', intervalMinutes: 30 },
  { id: 'hourly', label: 'Hourly', intervalMinutes: 60 },
  { id: '6h', label: 'Every 6 hours', intervalMinutes: 360 },
  { id: '12h', label: 'Every 12 hours', intervalMinutes: 720 },
  { id: 'daily', label: 'Daily', intervalMinutes: 1440 },
  { id: 'weekly', label: 'Weekly', intervalMinutes: 10080 },
] as const

export const MIN_JOB_INTERVAL_MINUTES = 5
export const MAX_JOB_INTERVAL_MINUTES = 43200 // 30 days

export interface JobConfigFieldDef {
  key: string
  label: string
  type: 'number' | 'boolean' | 'select' | 'text'
  description?: string
  defaultValue: number | boolean | string
  min?: number
  max?: number
  options?: Array<{ label: string; value: string }>
}

export interface JobConfigSpec {
  mode: 'fields' | 'custom'
  customPanel?: 'video-harvester'
  fields?: JobConfigFieldDef[]
}

export interface ScheduledJobDef {
  id: string
  name: string
  description: string
  category: JobCategory
  /** Execution & visibility scope: platform (super_admin), portal (tenant manager), or user (personal). */
  scope?: JobScope
  scheduleLabel: string
  defaultIntervalMinutes: number
  endpointPath: string
  method: 'GET' | 'POST'
  defaultEnabled: boolean
  /** When true, suppress AI Bus `scheduler` posts on zero-work ticks (errors always report). */
  quietOnNoop?: boolean
  /** Optional hybrid configurator rendered inline in /dashboard/admin/jobs */
  configSpec?: JobConfigSpec
}

export interface ScheduledJobState {
  enabled: boolean
  intervalMinutes: number | null
  lastRunAt: string | null
  lastStatus: JobRunStatus
  lastDurationMs: number | null
  lastSummary: string | null
  runCount: number
  lastRunBy: string | null
}

export interface ScheduledJobView extends ScheduledJobDef, ScheduledJobState {
  effectiveIntervalMinutes: number
  isCustomSchedule: boolean
  /** True for user/portal-added dynamic processor instances (can be deleted). */
  isDynamic?: boolean
  processorType?: ProcessorTypeId
  profileId?: string
}

export function getJobScope(def: Pick<ScheduledJobDef, 'scope'>): JobScope {
  return def.scope ?? 'platform'
}

export function formatIntervalLabel(minutes: number): string {
  const preset = SCHEDULE_PRESETS.find((p) => p.intervalMinutes === minutes)
  if (preset) return preset.label
  if (minutes < 60) return `Every ${minutes} min`
  if (minutes % 1440 === 0) {
    const days = minutes / 1440
    return days === 1 ? 'Daily' : `Every ${days} days`
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60
    return hours === 1 ? 'Hourly' : `Every ${hours} hours`
  }
  return `Every ${minutes} min`
}

export function resolveIntervalMinutes(input: {
  preset?: unknown
  intervalMinutes?: unknown
}): number | null {
  if (typeof input.intervalMinutes === 'number' && Number.isFinite(input.intervalMinutes)) {
    const rounded = Math.round(input.intervalMinutes)
    if (rounded >= MIN_JOB_INTERVAL_MINUTES && rounded <= MAX_JOB_INTERVAL_MINUTES) {
      return rounded
    }
    return null
  }
  if (typeof input.preset === 'string' && input.preset.trim()) {
    const key = input.preset.trim().toLowerCase()
    const direct = SCHEDULE_PRESETS.find(
      (p) => p.id === key || p.label.toLowerCase() === key,
    )
    if (direct) return direct.intervalMinutes
    if (key === '1h' || key === 'every hour' || key === 'hour') return 60
    if (key === '24h' || key === '1d' || key === 'every day' || key === 'day') return 1440
    if (key === '7d' || key === '1w' || key === 'every week' || key === 'week') return 10080
    if (key === 'default' || key === 'reset') return 0
  }
  return null
}

/**
 * Runtime gate evaluated by Payload's cronTasks before executing a handler.
 * Uses a 30-second grace window so cron jitter does not cause accidental skips.
 */
export function shouldRunJobNow(
  state: ScheduledJobState,
  def: ScheduledJobDef,
  nowMs: number = Date.now(),
): { run: boolean; reason?: 'paused' | 'interval_not_elapsed'; nextDueInMin?: number } {
  if (!state.enabled) {
    return { run: false, reason: 'paused' }
  }
  const effectiveMin = state.intervalMinutes ?? def.defaultIntervalMinutes
  if (!state.lastRunAt || effectiveMin <= 0) {
    return { run: true }
  }
  const lastMs = Date.parse(state.lastRunAt)
  if (!Number.isFinite(lastMs)) return { run: true }
  const requiredMs = Math.max(0, effectiveMin * 60_000 - 30_000)
  const elapsedMs = nowMs - lastMs
  if (elapsedMs < requiredMs) {
    return {
      run: false,
      reason: 'interval_not_elapsed',
      nextDueInMin: Math.max(1, Math.ceil((effectiveMin * 60_000 - elapsedMs) / 60_000)),
    }
  }
  return { run: true }
}

export const SCHEDULED_JOBS_REGISTRY: readonly ScheduledJobDef[] = [
  {
    id: 'sequence-tick',
    name: 'CRM Drip Sequences',
    description: 'Dispatches due email drip steps for active contact enrollments.',
    category: 'comms',
    scheduleLabel: 'Every 15 min',
    defaultIntervalMinutes: 15,
    endpointPath: '/api/sequence-ops/tick',
    method: 'POST',
    defaultEnabled: true,
    quietOnNoop: true,
    configSpec: {
      mode: 'fields',
      fields: [
        {
          key: 'dailyWarmupCap',
          label: 'Daily Warmup Cap (emails/day)',
          type: 'number',
          defaultValue: 40,
          min: 5,
          max: 500,
          description: 'Maximum outbound sequence emails dispatched per 24h window.',
        },
        {
          key: 'batchSize',
          label: 'Batch Size per Tick',
          type: 'number',
          defaultValue: 20,
          min: 1,
          max: 100,
        },
      ],
    },
  },
  {
    id: 'youtube-poll',
    name: 'YouTube Channel Poller',
    description:
      'Polls connected YouTube channels for new uploads, mirrors them into Posts, and optionally generates AI titles, chapters, and branded thumbnail overlays.',
    category: 'content',
    scope: 'portal',
    scheduleLabel: 'Daily',
    defaultIntervalMinutes: 1440,
    endpointPath: '/api/youtube/poll',
    method: 'GET',
    defaultEnabled: true,
    configSpec: {
      mode: 'fields',
      fields: [
        {
          key: 'maxPerPoll',
          label: 'Max Videos per Channel Poll',
          type: 'number',
          defaultValue: 15,
          min: 1,
          max: 50,
        },
        {
          key: 'autoUpdateYouTubeDescription',
          label: '2-Way Chapter & Description Writeback',
          type: 'boolean',
          defaultValue: true,
          description: 'Push generated 00:00 chapters back to YouTube when OAuth is connected.',
        },
        {
          key: 'autoGenerateTitle',
          label: 'Generate AI Title on New Videos',
          type: 'boolean',
          defaultValue: true,
          description: 'Generate a polished title and sync it back to YouTube when OAuth is connected.',
        },
        {
          key: 'autoGenerateThumbnailOverlay',
          label: 'Apply Thumbnail Overlay & Title on New Videos',
          type: 'boolean',
          defaultValue: true,
          description:
            'Composite the portal brand overlay + title onto new video thumbnails and push to YouTube (thumbnails.set).',
        },
      ],
    },
  },
  {
    id: 'video-harvester',
    name: 'Daily Video Harvester & Digests',
    description:
      'Runs one or more named Daily Digests per portal/user (channels, topics, Liked videos, or Queue playlists), frames best clips, syncs Unlisted playlists, and publishes Daily Digests.',
    category: 'content',
    scope: 'portal',
    scheduleLabel: 'Daily',
    defaultIntervalMinutes: 1440,
    endpointPath: '/api/harvester-ops/cron',
    method: 'POST',
    defaultEnabled: true,
    quietOnNoop: true,
    configSpec: {
      mode: 'custom',
      customPanel: 'video-harvester',
    },
  },
  {
    id: 'spaces-digest',
    name: 'Spaces Guardian Digest',
    description: 'Sends daily or weekly email rollups of Spaces activity and unread mentions to opted-in members.',
    category: 'comms',
    scope: 'user',
    scheduleLabel: 'Daily',
    defaultIntervalMinutes: 1440,
    endpointPath: '/api/spaces-ops/digest-cron',
    method: 'GET',
    defaultEnabled: true,
    configSpec: {
      mode: 'fields',
      fields: [
        {
          key: 'defaultCadence',
          label: 'Default Member Digest Cadence',
          type: 'select',
          defaultValue: 'daily',
          options: [
            { label: 'Daily', value: 'daily' },
            { label: 'Weekly', value: 'weekly' },
          ],
        },
        {
          key: 'quietOnEmpty',
          label: 'Skip Digest When No New Activity',
          type: 'boolean',
          defaultValue: true,
        },
      ],
    },
  },
  {
    id: 'email-poll',
    name: 'Inbound Email Poller',
    description: 'Ingests inbound replies from configured email connectors into Spaces & CRM.',
    category: 'comms',
    scope: 'portal',
    scheduleLabel: 'Every 10 min',
    defaultIntervalMinutes: 10,
    endpointPath: '/api/email/poll',
    method: 'GET',
    defaultEnabled: true,
    quietOnNoop: true,
  },
  {
    id: 'connector-health-cron',
    name: 'Connector Health Watchdog',
    description: 'Verifies OAuth tokens and webhook liveness across active portal connectors.',
    category: 'ops',
    scheduleLabel: 'Every 30 min',
    defaultIntervalMinutes: 30,
    endpointPath: '/api/connector-ops/health',
    method: 'GET',
    defaultEnabled: true,
    quietOnNoop: true,
  },
  {
    id: 'events-complete-cron',
    name: 'Past Events Auto-Complete',
    description: 'Transitions ended upcoming/live events to completed status automatically.',
    category: 'commerce',
    scheduleLabel: 'Hourly',
    defaultIntervalMinutes: 60,
    endpointPath: '/api/event-ops/complete',
    method: 'GET',
    defaultEnabled: true,
    quietOnNoop: true,
  },
  {
    id: 'heal-stalled-messages',
    name: 'LEO Stalled Turn Watchdog',
    description: 'Detects and heals stalled LEO placeholder messages whose worker turn timed out.',
    category: 'ops',
    scheduleLabel: 'Every 5 min',
    defaultIntervalMinutes: 5,
    endpointPath: '/api/message-ops/heal-stalled',
    method: 'GET',
    defaultEnabled: true,
    quietOnNoop: true,
  },
  {
    id: 'federation-heartbeat',
    name: 'Federation Heartbeat',
    description: 'Publishes mesh heartbeat and syncs active federation peer health.',
    category: 'ops',
    scheduleLabel: 'Every 5 min',
    defaultIntervalMinutes: 5,
    endpointPath: '/api/federation/heartbeat-cron',
    method: 'GET',
    defaultEnabled: true,
    quietOnNoop: true,
  },
  {
    id: 'notifications-poll',
    name: 'Notifications Poller',
    description: 'Processes pending notification digests and delivery queues.',
    category: 'comms',
    scope: 'user',
    scheduleLabel: 'Every 5 min',
    defaultIntervalMinutes: 5,
    endpointPath: '/api/notifications/poll',
    method: 'GET',
    defaultEnabled: true,
    quietOnNoop: true,
  },
  {
    id: 'verify-onboarding',
    name: 'Onboarding Verifier',
    description: 'Daily verification sweep ensuring newly provisioned portals have intact spaces & nav.',
    category: 'ops',
    scheduleLabel: 'Daily',
    defaultIntervalMinutes: 1440,
    endpointPath: '/api/provision-ops/verify-onboarding?all=1',
    method: 'GET',
    defaultEnabled: true,
  },
  {
    id: 'solvency-briefing',
    name: 'Daily Solvency Briefing',
    description: 'Compiles daily platform revenue, fee, and cost solvency telemetry.',
    category: 'commerce',
    scheduleLabel: 'Daily',
    defaultIntervalMinutes: 1440,
    endpointPath: '/api/solvency-ops/briefing',
    method: 'GET',
    defaultEnabled: true,
  },
  {
    id: 'log-consolidate',
    name: 'Hippocampus Log Consolidation',
    description: 'Nightly log triage keeping unresolved errors and compacting routine noise.',
    category: 'ops',
    scheduleLabel: 'Daily',
    defaultIntervalMinutes: 1440,
    endpointPath: '/api/log-ops/consolidate',
    method: 'GET',
    defaultEnabled: true,
  },
  {
    id: 'chronicler-batch',
    name: 'Chronicler Transcript Batcher',
    description: 'Processes pending YouTube transcripts into the Time+Geo Fact Ledger in safe batches (paused by default).',
    category: 'content',
    scope: 'portal',
    scheduleLabel: 'Every 30 min',
    defaultIntervalMinutes: 30,
    endpointPath: '/api/provision-ops/chronicle/cron-tick',
    method: 'POST',
    defaultEnabled: false,
    quietOnNoop: true,
  },
] as const

const NOOP_COUNTER_KEYS = [
  'processed',
  'sent',
  'healed',
  'synced',
  'created',
  'updated',
  'completed',
  'imported',
  'dispatched',
  'facts',
  'enrolled',
  'expired',
  'count',
  'totalProcessed',
] as const

/**
 * Detect whether a scheduled job JSON response indicates a zero-work tick.
 * Used with `quietOnNoop` so high-frequency watchdogs don't flood AI Bus -> scheduler.
 */
export function isJobResponseNoop(body: Record<string, unknown> | null | undefined): boolean {
  if (!body || typeof body !== 'object') return false
  if (body.skipped === true || body.noop === true) return true
  if (typeof body.errors === 'number' && body.errors > 0) return false
  let foundCounter = false
  for (const key of NOOP_COUNTER_KEYS) {
    const val = body[key]
    if (typeof val === 'number' && Number.isFinite(val)) {
      foundCounter = true
      if (val > 0) return false
    }
  }
  return foundCounter
}

export function getScheduledJobDef(jobId: string): ScheduledJobDef | undefined {
  return SCHEDULED_JOBS_REGISTRY.find((j) => j.id === jobId)
}

export function defaultJobState(def: ScheduledJobDef): ScheduledJobState {
  return {
    enabled: def.defaultEnabled,
    intervalMinutes: null,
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
    const parsedInterval =
      typeof parsed.intervalMinutes === 'number' &&
      Number.isFinite(parsed.intervalMinutes) &&
      parsed.intervalMinutes >= MIN_JOB_INTERVAL_MINUTES &&
      parsed.intervalMinutes <= MAX_JOB_INTERVAL_MINUTES
        ? Math.round(parsed.intervalMinutes)
        : null
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : base.enabled,
      intervalMinutes: parsedInterval,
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

export function buildJobView(def: ScheduledJobDef, state: ScheduledJobState): ScheduledJobView {
  const effectiveIntervalMinutes = state.intervalMinutes ?? def.defaultIntervalMinutes
  const isCustomSchedule =
    state.intervalMinutes !== null && state.intervalMinutes !== def.defaultIntervalMinutes
  return {
    ...def,
    ...state,
    scheduleLabel: isCustomSchedule
      ? formatIntervalLabel(effectiveIntervalMinutes)
      : def.scheduleLabel,
    effectiveIntervalMinutes,
    isCustomSchedule,
  }
}

export function mergeJobStates(
  savedSettings: Record<string, string>,
  registry: readonly ScheduledJobDef[] = SCHEDULED_JOBS_REGISTRY,
): ScheduledJobView[] {
  return registry.map((def) => buildJobView(def, parseJobState(savedSettings[`job:${def.id}`], def)))
}

export function buildDynamicJobView(inst: DynamicScheduledJobInstance): ScheduledJobView {
  const proc = getJobProcessorDef(inst.processorType) || JOB_PROCESSOR_TYPES[0]!
  const effectiveIntervalMinutes = inst.intervalMinutes ?? proc.defaultIntervalMinutes
  const isCustomSchedule =
    inst.intervalMinutes !== null && inst.intervalMinutes !== proc.defaultIntervalMinutes
  return {
    id: inst.id,
    name: inst.name,
    description: inst.description || proc.description,
    category: proc.category,
    scope: inst.scope || proc.scope,
    scheduleLabel: formatIntervalLabel(effectiveIntervalMinutes),
    defaultIntervalMinutes: proc.defaultIntervalMinutes,
    endpointPath: `/api/harvester-ops/run?profileId=${encodeURIComponent(inst.profileId)}`,
    method: 'POST',
    defaultEnabled: true,
    configSpec: { mode: 'custom', customPanel: proc.customPanel },
    enabled: inst.enabled,
    intervalMinutes: inst.intervalMinutes,
    lastRunAt: inst.lastRunAt,
    lastStatus: inst.lastStatus,
    lastDurationMs: inst.lastDurationMs,
    lastSummary: inst.lastSummary,
    runCount: inst.runCount,
    lastRunBy: inst.lastRunBy,
    effectiveIntervalMinutes,
    isCustomSchedule,
    isDynamic: true,
    processorType: inst.processorType,
    profileId: inst.profileId,
  }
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
