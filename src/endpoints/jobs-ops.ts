import type { PayloadHandler, PayloadRequest } from 'payload'

import { checkRole, ADMIN_ROLES } from '@/access/utilities'
import { canManagePortal } from '@/utilities/canManagePortal'
import { getJsonSetting, getSetting, getSettings, setJsonSetting, setSetting } from '@/services/SettingService'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import {
  buildDynamicJobView,
  buildJobView,
  getJobProcessorDef,
  getJobScope,
  getScheduledJobDef,
  isDynamicJobId,
  mergeJobStates,
  parseJobState,
  resolveIntervalMinutes,
  summarizeJobResponse,
  type DynamicScheduledJobInstance,
  type ScheduledJobState,
} from '@/utilities/scheduledJobs'
import {
  runVideoHarvesterForTenant,
  sanitizeHarvesterProfileId,
  saveHarvesterConfig,
} from '@/lib/youtube/videoHarvester'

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
import { emitSchedulerReport } from '@/jobs/cronTasks'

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
const DYNAMIC_INSTANCES_ENTITY = 'ScheduledJobs'
const DYNAMIC_INSTANCES_ID = 'instances'
const DYNAMIC_INSTANCES_KEY = 'list'

function getJobStorageScope(
  def: { id: string; scope?: 'platform' | 'portal' | 'user' },
  tenantId: number | string,
): { entityName: string; entityId: string; tenantId?: number } {
  return getJobScope(def) === 'platform'
    ? JOBS_SCOPE
    : { entityName: 'ScheduledJobs', entityId: 'portal', tenantId: Number(tenantId) }
}

export async function loadDynamicJobInstances(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any,
  tenantId: number | string,
): Promise<DynamicScheduledJobInstance[]> {
  try {
    const list = await getJsonSetting<DynamicScheduledJobInstance[]>(
      payload,
      { entityName: DYNAMIC_INSTANCES_ENTITY, entityId: DYNAMIC_INSTANCES_ID, tenantId: Number(tenantId) },
      DYNAMIC_INSTANCES_KEY,
    )
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

async function saveDynamicJobInstances(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any,
  tenantId: number | string,
  list: DynamicScheduledJobInstance[],
): Promise<void> {
  await setJsonSetting(
    payload,
    { entityName: DYNAMIC_INSTANCES_ENTITY, entityId: DYNAMIC_INSTANCES_ID, tenantId: Number(tenantId) },
    DYNAMIC_INSTANCES_KEY,
    list,
    { isPrivate: false },
  )
}

async function requirePortalOrAdmin(
  req: PayloadRequest,
  tenantId: number | string,
): Promise<Response | null> {
  if (!req.user?.id) {
    return Response.json({ message: 'Authentication required.' }, { status: 401 })
  }
  if (checkRole(ADMIN_ROLES, req.user)) return null
  const allowed = await canManagePortal(req.payload, req.user, tenantId)
  if (!allowed) {
    return Response.json({ message: 'Portal manager permission required.' }, { status: 403 })
  }
  return null
}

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
  const tenantId = await resolveScopeTenantId(req)
  const denied = await requirePortalOrAdmin(req, tenantId)
  if (denied) return denied

  const isPlatformAdmin = Boolean(req.user && checkRole(ADMIN_ROLES, req.user))
  const saved = await getSettings(req.payload, JOBS_SCOPE, { includePrivate: true })
  const portalSaved: Record<string, string> = await getSettings(
    req.payload,
    { entityName: 'ScheduledJobs', entityId: 'portal', tenantId: Number(tenantId) },
    { includePrivate: true },
  ).catch(() => ({} as Record<string, string>))
  const builtIn = mergeJobStates(saved)
    .filter((j) => isPlatformAdmin || getJobScope(j) !== 'platform')
    .map((j) => {
      if (getJobScope(j) === 'platform') return j
      const rawPortal = portalSaved[`job:${j.id}`]
      if (rawPortal) {
        try {
          return { ...j, ...(JSON.parse(rawPortal) as Partial<typeof j>) }
        } catch {
          /* ignore */
        }
      }
      return {
        ...j,
        lastRunAt: null,
        lastStatus: 'idle' as const,
        lastDurationMs: null,
        lastSummary: null,
        runCount: 0,
      }
    })
  const dynamic = (await loadDynamicJobInstances(req.payload, tenantId)).map(buildDynamicJobView)
  return Response.json({ ok: true, jobs: [...dynamic, ...builtIn] })
}

/**
 * POST /api/jobs-ops/instances — Create or delete a dynamic processor instance
 * (e.g., multiple Daily Digests, Liked Videos Harvester, or YouTube Channel Feeds).
 */
export const jobsInstancesHandler: PayloadHandler = async (req: PayloadRequest) => {
  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON body.' }, { status: 400 })
  }

  const tenantId =
    body.tenantId != null && /^\d+$/.test(String(body.tenantId))
      ? Number(body.tenantId)
      : Number(await resolveScopeTenantId(req))
  const denied = await requirePortalOrAdmin(req, tenantId)
  if (denied) return denied

  const action = String(body.action || 'create').trim().toLowerCase()
  const list = await loadDynamicJobInstances(req.payload, tenantId)

  if (action === 'delete') {
    const jobId = String(body.jobId || '').trim()
    if (!jobId || !isDynamicJobId(jobId)) {
      return Response.json({ message: 'Valid dynamic jobId required.' }, { status: 400 })
    }
    const next = list.filter((i) => i.id !== jobId)
    await saveDynamicJobInstances(req.payload, tenantId, next)
    return Response.json({ ok: true, deletedId: jobId })
  }

  // Create new processor instance
  const processorTypeRaw = String(body.processorType || 'daily-digest').trim()
  const proc = getJobProcessorDef(processorTypeRaw)
  if (!proc) {
    return Response.json({ message: `Unknown processorType: ${processorTypeRaw}` }, { status: 400 })
  }

  const name = String(body.name || '').trim()
  if (!name) {
    return Response.json({ message: 'Automation name is required.' }, { status: 400 })
  }

  const baseSlug = sanitizeHarvesterProfileId(name)
  const uniqueSlug =
    baseSlug === 'default' || list.some((i) => i.profileId === baseSlug)
      ? `${baseSlug}-${Date.now().toString(36).slice(-4)}`
      : baseSlug

  const resolvedInterval = resolveIntervalMinutes({
    preset: body.preset,
    intervalMinutes: body.intervalMinutes,
  })
  const intervalMinutes =
    resolvedInterval && resolvedInterval > 0 ? resolvedInterval : proc.defaultIntervalMinutes

  const instance: DynamicScheduledJobInstance = {
    id: `inst:${proc.processorType}:${uniqueSlug}`,
    processorType: proc.processorType,
    name,
    description:
      typeof body.description === 'string' && body.description.trim()
        ? body.description.trim()
        : proc.description,
    scope: proc.scope,
    tenantId,
    profileId: uniqueSlug,
    enabled: true,
    intervalMinutes,
    lastRunAt: null,
    lastStatus: 'idle',
    lastDurationMs: null,
    lastSummary: null,
    runCount: 0,
    lastRunBy: null,
    createdAt: new Date().toISOString(),
  }

  // Seed matching Harvester profile so ⚙ Configure opens pre-populated
  const isLikedProc = proc.processorType === 'liked-videos-harvest'
  await saveHarvesterConfig(
    req.payload,
    tenantId,
    {
      profileId: uniqueSlug,
      profileName: name,
      enabled: true,
      precisCategoryName: name,
      sourceMode: isLikedProc ? 'liked' : 'channels',
      includeLikedVideos: isLikedProc,
      channels: [],
      searchQueries: [],
    },
    uniqueSlug,
  )

  await saveDynamicJobInstances(req.payload, tenantId, [instance, ...list])
  return Response.json({ ok: true, job: buildDynamicJobView(instance) })
}

export const jobsToggleHandler: PayloadHandler = async (req: PayloadRequest) => {
  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON body.' }, { status: 400 })
  }

  const jobId = String(body.jobId || '').trim()
  if (typeof body.enabled !== 'boolean') {
    return Response.json({ message: '`enabled` must be a boolean.' }, { status: 400 })
  }

  const tenantId = await resolveScopeTenantId(req)
  if (isDynamicJobId(jobId)) {
    const denied = await requirePortalOrAdmin(req, tenantId)
    if (denied) return denied
    const list = await loadDynamicJobInstances(req.payload, tenantId)
    const idx = list.findIndex((i) => i.id === jobId)
    if (idx < 0) return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
    list[idx] = { ...list[idx]!, enabled: body.enabled }
    await saveDynamicJobInstances(req.payload, tenantId, list)
    return Response.json({ ok: true, job: buildDynamicJobView(list[idx]!) })
  }

  const def = getScheduledJobDef(jobId)
  if (!def) {
    return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
  }
  const denied =
    getJobScope(def) === 'platform'
      ? requirePlatformAdmin(req)
      : await requirePortalOrAdmin(req, tenantId)
  if (denied) return denied

  const storageScope = getJobStorageScope(def, tenantId)
  const raw = await getSetting(req.payload, storageScope, `job:${def.id}`)
  const current = parseJobState(raw, def)
  const next: ScheduledJobState = { ...current, enabled: body.enabled }

  await setSetting(
    req.payload,
    storageScope,
    `job:${def.id}`,
    JSON.stringify(next),
    { isPrivate: true },
  )

  return Response.json({ ok: true, job: buildJobView(def, next) })
}

export const jobsScheduleHandler: PayloadHandler = async (req: PayloadRequest) => {
  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON body.' }, { status: 400 })
  }

  const jobId = String(body.jobId || '').trim()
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
  if (isDynamicJobId(jobId)) {
    const denied = await requirePortalOrAdmin(req, tenantId)
    if (denied) return denied
    const list = await loadDynamicJobInstances(req.payload, tenantId)
    const idx = list.findIndex((i) => i.id === jobId)
    if (idx < 0) return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
    list[idx] = { ...list[idx]!, intervalMinutes: resolved === 0 ? null : resolved }
    await saveDynamicJobInstances(req.payload, tenantId, list)
    return Response.json({ ok: true, job: buildDynamicJobView(list[idx]!) })
  }

  const def = getScheduledJobDef(jobId)
  if (!def) {
    return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
  }
  const denied =
    getJobScope(def) === 'platform'
      ? requirePlatformAdmin(req)
      : await requirePortalOrAdmin(req, tenantId)
  if (denied) return denied

  const storageScope = getJobStorageScope(def, tenantId)
  const raw = await getSetting(req.payload, storageScope, `job:${def.id}`)
  const current = parseJobState(raw, def)
  const next: ScheduledJobState = {
    ...current,
    intervalMinutes: resolved === 0 ? null : resolved,
  }

  await setSetting(
    req.payload,
    storageScope,
    `job:${def.id}`,
    JSON.stringify(next),
    { isPrivate: true },
  )

  return Response.json({ ok: true, job: buildJobView(def, next) })
}

export const jobsRunHandler: PayloadHandler = async (req: PayloadRequest) => {
  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON body.' }, { status: 400 })
  }

  const jobId = String(body.jobId || '').trim()
  const tenantId = await resolveScopeTenantId(req)

  if (isDynamicJobId(jobId)) {
    const denied = await requirePortalOrAdmin(req, tenantId)
    if (denied) return denied
    const list = await loadDynamicJobInstances(req.payload, tenantId)
    const idx = list.findIndex((i) => i.id === jobId)
    if (idx < 0) return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
    const inst = list[idx]!
    const startedAt = Date.now()
    let status: 'ok' | 'error' = 'ok'
    let summary = ''
    try {
      const receipt = await runVideoHarvesterForTenant(req.payload, Number(tenantId), {
        manual: true,
        profileId: inst.profileId,
      })
      status = receipt.status === 'FAILED' ? 'error' : 'ok'
      summary = receipt.summary || `Created ${receipt.createdPosts} posts (${receipt.status})`
    } catch (err) {
      status = 'error'
      summary = err instanceof Error ? err.message.slice(0, 240) : 'Dynamic processor execution failed'
    }
    const updated: DynamicScheduledJobInstance = {
      ...inst,
      lastRunAt: new Date().toISOString(),
      lastStatus: status,
      lastDurationMs: Date.now() - startedAt,
      lastSummary: summary,
      runCount: inst.runCount + 1,
      lastRunBy: (req.user as { email?: string })?.email || String(req.user?.id || 'manager'),
    }
    list[idx] = updated
    await saveDynamicJobInstances(req.payload, tenantId, list)
    await emitSchedulerReport(req, {
      tenantId,
      jobId: updated.id,
      jobName: updated.name,
      durationMs: updated.lastDurationMs ?? 0,
      summary,
      status,
      triggeredBy: updated.lastRunBy || 'manual',
      body: { ok: status === 'ok', profileId: inst.profileId, summary },
    })
    return Response.json({ ok: status === 'ok', job: buildDynamicJobView(updated) })
  }

  const def = getScheduledJobDef(jobId)
  const handler = JOB_HANDLERS[jobId]
  if (!def || (!handler && jobId !== 'video-harvester')) {
    return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
  }
  const denied =
    getJobScope(def) === 'platform'
      ? requirePlatformAdmin(req)
      : await requirePortalOrAdmin(req, tenantId)
  if (denied) return denied

  const startedAt = Date.now()
  let status: 'ok' | 'error' = 'ok'
  let summary = ''

  if (jobId === 'video-harvester') {
    try {
      const profileId =
        typeof body.profileId === 'string' && body.profileId.trim() ? body.profileId.trim() : undefined
      const receipt = await runVideoHarvesterForTenant(req.payload, Number(tenantId), {
        manual: true,
        profileId,
      })
      status = receipt.status === 'FAILED' ? 'error' : 'ok'
      summary = receipt.summary || `Harvest ${receipt.status}: +${receipt.createdPosts} posts`
    } catch (err) {
      status = 'error'
      summary = err instanceof Error ? err.message.slice(0, 240) : 'Harvester execution failed'
    }
  } else if (handler) {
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
        payload: req.payload,
        user: req.user,
        context: req.context,
        i18n: req.i18n,
        t: req.t,
        locale: req.locale,
        fallbackLocale: req.fallbackLocale,
        url: syntheticUrl.toString(),
        method: def.method,
        headers,
        json: async () => ({}),
      } as unknown as PayloadRequest

      const res = await handler(syntheticReq)
      const text = await res.text().catch(() => '')
      status = res.ok ? 'ok' : 'error'
      summary = summarizeJobResponse(res.status, text)
    } catch (err) {
      status = 'error'
      summary = err instanceof Error ? err.message.slice(0, 240) : 'Unhandled job execution error'
    }
  }

  const durationMs = Date.now() - startedAt
  const storageScope = getJobStorageScope(def, tenantId)
  const raw = await getSetting(req.payload, storageScope, `job:${def.id}`)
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
    storageScope,
    `job:${def.id}`,
    JSON.stringify(next),
    { isPrivate: true },
  )

  await emitSchedulerReport(req, {
    tenantId,
    jobId: def.id,
    jobName: def.name,
    durationMs,
    summary,
    status,
    triggeredBy: next.lastRunBy || 'manual',
    body: { ok: status === 'ok', summary },
  })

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
  const tenantId = await resolveScopeTenantId(req)
  const url = new URL(req.url || '', 'http://localhost')
  const jobId = String(url.searchParams.get('jobId') || '').trim()
  const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '35', 10) || 35, 5), 100)

  if (isDynamicJobId(jobId)) {
    const denied = await requirePortalOrAdmin(req, tenantId)
    if (denied) return denied
    const list = await loadDynamicJobInstances(req.payload, tenantId)
    const inst = list.find((i) => i.id === jobId)
    if (!inst) {
      return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
    }
    return Response.json({
      ok: true,
      job: buildDynamicJobView(inst),
      schedulerMessages: [],
      errorLogs: [],
      payloadJobs: [],
    })
  }

  const def = getScheduledJobDef(jobId)
  if (!def) {
    return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
  }
  const denied =
    getJobScope(def) === 'platform'
      ? requirePlatformAdmin(req)
      : await requirePortalOrAdmin(req, tenantId)
  if (denied) return denied

  const storageScope = getJobStorageScope(def, tenantId)
  const raw = await getSetting(req.payload, storageScope, `job:${def.id}`)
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
  const tenantId = await resolveScopeTenantId(req)
  const url = new URL(req.url || '', 'http://localhost')
  const jobId = String(url.searchParams.get('jobId') || '').trim()
  const def = getScheduledJobDef(jobId)
  if (!def) {
    return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
  }

  const denied =
    getJobScope(def) === 'platform'
      ? requirePlatformAdmin(req)
      : await requirePortalOrAdmin(req, tenantId)
  if (denied) return denied

  const defaults: Record<string, unknown> = {}
  for (const f of def.configSpec?.fields || []) {
    defaults[f.key] = f.defaultValue
  }

  const storageScope = { ...getJobStorageScope(def, tenantId), tenantId: Number(tenantId) }
  let saved: Record<string, unknown> = {}
  try {
    const raw =
      (await getSetting(req.payload, storageScope, `config:${def.id}`)) ??
      (await getSetting(req.payload, JOBS_SCOPE, `config:${def.id}`))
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
  const tenantId = await resolveScopeTenantId(req)
  const body = (await req.json?.().catch(() => ({}))) as {
    jobId?: string
    values?: Record<string, unknown>
  }
  const jobId = String(body.jobId || '').trim()
  const def = getScheduledJobDef(jobId)
  if (!def) {
    return Response.json({ message: `Unknown job: ${jobId}` }, { status: 404 })
  }

  const denied =
    getJobScope(def) === 'platform'
      ? requirePlatformAdmin(req)
      : await requirePortalOrAdmin(req, tenantId)
  if (denied) return denied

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

  // Always include tenantId so SettingService.setSetting succeeds (portal jobs save per-portal)
  const storageScope = { ...getJobStorageScope(def, tenantId), tenantId: Number(tenantId) }
  await setSetting(req.payload, storageScope, `config:${def.id}`, JSON.stringify(sanitized), {
    isPrivate: false,
  })
  return Response.json({ ok: true, jobId: def.id, values: sanitized })
}
