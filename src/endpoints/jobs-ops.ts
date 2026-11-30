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
