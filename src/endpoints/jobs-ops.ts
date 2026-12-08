import type { PayloadHandler, PayloadRequest } from 'payload'

import { checkRole, ADMIN_ROLES } from '@/access/utilities'
import { getSetting, getSettings, setSetting } from '@/services/SettingService'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import {
  buildJobView,
  getScheduledJobDef,
  mergeJobStates,
  parseJobState,
  resolveIntervalMinutes,
  summarizeJobResponse,
  type ScheduledJobState,
} from '@/utilities/scheduledJobs'

import { sequenceTickHandler } from '@/endpoints/sequence-tick'
import { youtubePollHandler } from '@/endpoints/youtube-poll'
import { spacesDigestCronHandler } from '@/endpoints/spaces-notifications'
import { emailPollHandler } from '@/endpoints/email-poll'
import { connectorHealthCronHandler } from '@/endpoints/connector-health-cron'
import { eventsCompleteCronHandler } from '@/endpoints/events-complete-cron'
import { healStalledMessagesHandler } from '@/endpoints/heal-stalled-messages'
import { logConsolidateHandler } from '@/endpoints/log-consolidate'
import { federationHeartbeatCronHandler } from '@/endpoints/federation-heartbeat-cron'
import { notificationsPollHandler } from '@/endpoints/notifications-poll'
import { verifyOnboardingHandler } from '@/endpoints/verify-onboarding'
import { solvencyBriefingHandler } from '@/endpoints/solvency-briefing'
import { chronicleCronTickHandler } from '@/endpoints/chronicle-ops'

/**
 * Oqtane Management Suite #21.3 — Scheduled Jobs Console API
 *
 *   GET  /api/jobs-ops/status — list all recurring jobs with last run, status, enabled flag
 *   POST /api/jobs-ops/toggle — enable or disable a scheduled job
 *   POST /api/jobs-ops/run    — invoke a job handler immediately and record telemetry
 *
 * Security invariants:
 *   - Strictly gated to platform admins (`checkRole(ADMIN_ROLES, user)`).
 *   - Never exposes `CRON_SECRET` to the client; injects it server-side when invoking handlers.
 *   - Zero DB migrations (persisted in `SettingService` under `ScheduledJobs / global`).
 */

const JOB_HANDLERS: Record<string, PayloadHandler> = {
  'sequence-tick': sequenceTickHandler,
  'youtube-poll': youtubePollHandler,
  'spaces-digest': spacesDigestCronHandler,
  'email-poll': emailPollHandler,
  'connector-health-cron': connectorHealthCronHandler,
  'events-complete-cron': eventsCompleteCronHandler,
  'heal-stalled-messages': healStalledMessagesHandler,
  'federation-heartbeat': federationHeartbeatCronHandler,
  'notifications-poll': notificationsPollHandler,
  'verify-onboarding': verifyOnboardingHandler,
  'solvency-briefing': solvencyBriefingHandler,
  'log-consolidate': logConsolidateHandler,
  'chronicler-batch': chronicleCronTickHandler,
}

const JOBS_SCOPE = { entityName: 'ScheduledJobs', entityId: 'global' }

async function resolveScopeTenantId(req: PayloadRequest): Promise<number | string> {
  const { tenantId } = await resolveTenantFromHeaders()
  if (tenantId != null) return tenantId
  const first = await req.payload.find({
    collection: 'tenants',
    limit: 1,
    depth: 0,
    overrideAccess: true,
    req,
  })
  return (first.docs?.[0] as { id?: number | string } | undefined)?.id ?? 1
}

function requirePlatformAdmin(req: PayloadRequest): Response | null {
  if (!req.user?.id) {
    return Response.json({ message: 'Authentication required.' }, { status: 401 })
  }
  if (!checkRole(ADMIN_ROLES, req.user)) {
    return Response.json({ message: 'Platform admin permission required.' }, { status: 403 })
  }
  return null
}

export const jobsStatusHandler: PayloadHandler = async (req: PayloadRequest) => {
  const denied = requirePlatformAdmin(req)
  if (denied) return denied

  const saved = await getSettings(req.payload, JOBS_SCOPE, { includePrivate: true })
  const jobs = mergeJobStates(saved)
  return Response.json({ ok: true, jobs })
}

export const jobsToggleHandler: PayloadHandler = async (req: PayloadRequest) => {
  const denied = requirePlatformAdmin(req)
  if (denied) return denied

  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON body.' }, { status: 400 })
  }

  const jobId = String(body.jobId || '').trim()
  const def = getScheduledJobDef(jobId)
  if (!def) {
    return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
  }
  if (typeof body.enabled !== 'boolean') {
    return Response.json({ message: '`enabled` must be a boolean.' }, { status: 400 })
  }

  const tenantId = await resolveScopeTenantId(req)
  const raw = await getSetting(req.payload, JOBS_SCOPE, `job:${def.id}`)
  const current = parseJobState(raw, def)
  const next: ScheduledJobState = { ...current, enabled: body.enabled }

  await setSetting(
    req.payload,
    { ...JOBS_SCOPE, tenantId },
    `job:${def.id}`,
    JSON.stringify(next),
    { isPrivate: true },
  )

  return Response.json({ ok: true, job: buildJobView(def, next) })
}

export const jobsScheduleHandler: PayloadHandler = async (req: PayloadRequest) => {
  const denied = requirePlatformAdmin(req)
  if (denied) return denied

  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON body.' }, { status: 400 })
  }

  const jobId = String(body.jobId || '').trim()
  const def = getScheduledJobDef(jobId)
  if (!def) {
    return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
  }

  const resolved = resolveIntervalMinutes({
    preset: body.preset,
    intervalMinutes: body.intervalMinutes,
  })
  if (resolved === null) {
    return Response.json(
      { message: 'Provide a valid preset (5m..weekly, default) or intervalMinutes (5..43200).' },
      { status: 400 },
    )
  }

  const tenantId = await resolveScopeTenantId(req)
  const raw = await getSetting(req.payload, JOBS_SCOPE, `job:${def.id}`)
  const current = parseJobState(raw, def)
  const next: ScheduledJobState = {
    ...current,
    intervalMinutes: resolved === 0 ? null : resolved,
  }

  await setSetting(
    req.payload,
    { ...JOBS_SCOPE, tenantId },
    `job:${def.id}`,
    JSON.stringify(next),
    { isPrivate: true },
  )

  return Response.json({ ok: true, job: buildJobView(def, next) })
}

export const jobsRunHandler: PayloadHandler = async (req: PayloadRequest) => {
  const denied = requirePlatformAdmin(req)
  if (denied) return denied

  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON body.' }, { status: 400 })
  }

  const jobId = String(body.jobId || '').trim()
  const def = getScheduledJobDef(jobId)
  const handler = JOB_HANDLERS[jobId]
  if (!def || !handler) {
    return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
  }

  const startedAt = Date.now()
  let status: 'ok' | 'error' = 'ok'
  let summary = ''

  try {
    const cronSecret = process.env.CRON_SECRET || ''
    const headers = new Headers(req.headers)
    if (cronSecret) {
      headers.set('authorization', `Bearer ${cronSecret}`)
      headers.set('x-cron-secret', cronSecret)
    }
    const baseUrl = req.url ? new URL(req.url).origin : 'http://localhost'
    const syntheticUrl = new URL(def.endpointPath, baseUrl)
    if (cronSecret) syntheticUrl.searchParams.set('key', cronSecret)

    const syntheticReq = {
      ...req,
      url: syntheticUrl.toString(),
      method: def.method,
      headers,
      json: async () => ({}),
    } as PayloadRequest

    const res = await handler(syntheticReq)
    const text = await res.text().catch(() => '')
    status = res.ok ? 'ok' : 'error'
    summary = summarizeJobResponse(res.status, text)
  } catch (err) {
    status = 'error'
    summary = err instanceof Error ? err.message.slice(0, 240) : 'Unhandled job execution error'
  }

  const durationMs = Date.now() - startedAt
  const tenantId = await resolveScopeTenantId(req)
  const raw = await getSetting(req.payload, JOBS_SCOPE, `job:${def.id}`)
  const current = parseJobState(raw, def)

  const next: ScheduledJobState = {
    ...current,
    lastRunAt: new Date().toISOString(),
    lastStatus: status,
    lastDurationMs: durationMs,
    lastSummary: summary,
    runCount: current.runCount + 1,
    lastRunBy: (req.user as { email?: string })?.email || String(req.user?.id || 'admin'),
  }

  await setSetting(
    req.payload,
    { ...JOBS_SCOPE, tenantId },
    `job:${def.id}`,
    JSON.stringify(next),
    { isPrivate: true },
  )

  return Response.json({ ok: status === 'ok', job: buildJobView(def, next) }, { status: 200 })
}

const JOB_ID_TO_CRON_SLUGS: Record<string, string[]> = {
  'connector-health-cron': ['connector-health-cron', 'connector-health'],
  'events-complete-cron': ['events-complete-cron', 'events-complete'],
}

/**
 * GET /api/jobs-ops/history?jobId=<id>&limit=35
 * Returns filtered AI Bus `#scheduler` messages, `application-logs` error rows,
 * and `payload-jobs` queue runs for a single scheduled task.
 */
export const jobsHistoryHandler: PayloadHandler = async (req: PayloadRequest) => {
  const denied = requirePlatformAdmin(req)
  if (denied) return denied

  const url = new URL(req.url || '', 'http://localhost')
  const jobId = String(url.searchParams.get('jobId') || '').trim()
  const def = getScheduledJobDef(jobId)
  if (!def) {
    return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
  }
  const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '35', 10) || 35, 5), 100)

  const raw = await getSetting(req.payload, JOBS_SCOPE, `job:${def.id}`)
  const job = buildJobView(def, parseJobState(raw, def))

  const slugAliases = JOB_ID_TO_CRON_SLUGS[def.id] || [def.id]
  const needles = [def.id.toLowerCase(), def.name.toLowerCase(), ...slugAliases.map((s) => s.toLowerCase())]

  // 1. Filtered AI Bus #scheduler messages
  let schedulerMessages: Array<{
    id: number | string
    createdAt: string
    text: string
    durationMs?: number | null
  }> = []
  try {
    const msgs = await req.payload.find({
      collection: 'messages',
      where: { channel: { equals: 'scheduler' } },
      sort: '-createdAt',
      limit: 120,
      depth: 0,
      overrideAccess: true,
    })
    schedulerMessages = (msgs.docs as unknown as Array<Record<string, unknown>>)
      .filter((m) => {
        const meta = (m.metadata as Record<string, unknown> | undefined) || {}
        const metaJobId = String(meta.jobId || '').toLowerCase()
        const metaSource = String(meta.source || '').toLowerCase()
        if (metaJobId && slugAliases.some((a) => a.toLowerCase() === metaJobId)) return true
        if (metaSource && needles.some((n) => metaSource.includes(n))) return true
        const contentObj = m.content as Record<string, unknown> | string | undefined
        const text =
          typeof contentObj === 'string'
            ? contentObj
            : String(contentObj?.text || contentObj?.message || '')
        const lower = text.toLowerCase()
        return needles.some((n) => lower.includes(n))
      })
      .slice(0, limit)
      .map((m) => {
        const contentObj = m.content as Record<string, unknown> | string | undefined
        const text =
          typeof contentObj === 'string'
            ? contentObj
            : String(contentObj?.text || contentObj?.message || JSON.stringify(contentObj || ''))
        const meta = (m.metadata as Record<string, unknown> | undefined) || {}
        return {
          id: m.id as number | string,
          createdAt: String(m.createdAt || ''),
          text,
          durationMs: typeof meta.durationMs === 'number' ? meta.durationMs : null,
        }
      })
  } catch {
    schedulerMessages = []
  }

  // 2. Filtered application-logs error entries
  let errorLogs: Array<{
    id: number | string
    createdAt: string
    level: string
    source: string
    message: string
    details?: string | null
    resolved?: boolean
  }> = []
  try {
    const logs = await req.payload.find({
      collection: 'application-logs',
      where: {
        or: [
          { source: { contains: def.id } },
          { url: { contains: def.endpointPath } },
          ...slugAliases.map((s) => ({ source: { contains: s } })),
        ],
      },
      sort: '-createdAt',
      limit,
      depth: 0,
      overrideAccess: true,
    })
    errorLogs = (logs.docs as unknown as Array<Record<string, unknown>>).map((l) => ({
      id: l.id as number | string,
      createdAt: String(l.createdAt || ''),
      level: String(l.level || 'error'),
      source: String(l.source || ''),
      message: String(l.message || ''),
      details: typeof l.details === 'string' ? l.details : null,
      resolved: Boolean(l.resolved),
    }))
  } catch {
    errorLogs = []
  }

  // 3. Filtered payload-jobs queue history
  let payloadJobs: Array<{
    id: number | string
    createdAt: string
    completedAt?: string | null
    taskSlug?: string
    hasError?: boolean
    totalTried?: number
    errorMessage?: string | null
  }> = []
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pJobs = await (req.payload as any).find({
      collection: 'payload-jobs',
      where: { taskSlug: { in: slugAliases } },
      sort: '-createdAt',
      limit,
      depth: 0,
      overrideAccess: true,
    })
    payloadJobs = (pJobs.docs as Array<Record<string, unknown>>).map((j) => {
      const logArr = Array.isArray(j.log) ? (j.log as Array<Record<string, unknown>>) : []
      const lastErr = logArr.find((e) => e?.error)?.error as { message?: string } | string | undefined
      return {
        id: j.id as number | string,
        createdAt: String(j.createdAt || ''),
        completedAt: typeof j.completedAt === 'string' ? j.completedAt : null,
        taskSlug: typeof j.taskSlug === 'string' ? j.taskSlug : undefined,
        hasError: Boolean(j.hasError),
        totalTried: typeof j.totalTried === 'number' ? j.totalTried : 0,
        errorMessage:
          typeof lastErr === 'string'
            ? lastErr
            : typeof lastErr === 'object' && lastErr?.message
              ? String(lastErr.message)
              : null,
      }
    })
  } catch {
    payloadJobs = []
  }

  return Response.json({ ok: true, job, schedulerMessages, errorLogs, payloadJobs })
}

/**
 * GET /api/jobs-ops/config?jobId=...
 * Returns the saved declarative field values merged with `def.configSpec.fields` defaults.
 */
export const jobsConfigGetHandler: PayloadHandler = async (req: PayloadRequest) => {
  const denied = requirePlatformAdmin(req)
  if (denied) return denied

  const url = new URL(req.url || '', 'http://localhost')
  const jobId = String(url.searchParams.get('jobId') || '').trim()
  const def = getScheduledJobDef(jobId)
  if (!def) {
    return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
  }

  const defaults: Record<string, unknown> = {}
  for (const f of def.configSpec?.fields || []) {
    defaults[f.key] = f.defaultValue
  }

  let saved: Record<string, unknown> = {}
  try {
    const raw = await getSetting(req.payload, JOBS_SCOPE, `config:${def.id}`)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object') saved = parsed as Record<string, unknown>
    }
  } catch {
    // Use defaults
  }

  return Response.json({ ok: true, jobId: def.id, values: { ...defaults, ...saved } })
}

/**
 * POST /api/jobs-ops/config
 * Saves declarative field values for a scheduled job in `SettingService`.
 */
export const jobsConfigPostHandler: PayloadHandler = async (req: PayloadRequest) => {
  const denied = requirePlatformAdmin(req)
  if (denied) return denied

  const body = (await req.json?.().catch(() => ({}))) as {
    jobId?: string
    values?: Record<string, unknown>
  }
  const jobId = String(body.jobId || '').trim()
  const def = getScheduledJobDef(jobId)
  if (!def) {
    return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
  }

  const sanitized: Record<string, unknown> = {}
  const incoming = body.values && typeof body.values === 'object' ? body.values : {}
  for (const f of def.configSpec?.fields || []) {
    const rawVal = incoming[f.key]
    if (f.type === 'boolean') {
      sanitized[f.key] = Boolean(rawVal ?? f.defaultValue)
    } else if (f.type === 'number') {
      let n = Number(rawVal ?? f.defaultValue)
      if (!Number.isFinite(n)) n = Number(f.defaultValue)
      if (typeof f.min === 'number') n = Math.max(f.min, n)
      if (typeof f.max === 'number') n = Math.min(f.max, n)
      sanitized[f.key] = n
    } else {
      sanitized[f.key] = String(rawVal ?? f.defaultValue)
    }
  }

  await setSetting(req.payload, JOBS_SCOPE, `config:${def.id}`, JSON.stringify(sanitized))
  return Response.json({ ok: true, jobId: def.id, values: sanitized })
}
