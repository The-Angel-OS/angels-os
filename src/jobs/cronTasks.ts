import { seoReport } from '@/services/guardianSeo'
/**
 * Scheduled work — the ten crontab lines, moved into Payload's jobs queue.
 *
 * The old design was an Alpine container running `crond` that curled this app's
 * own HTTP endpoints with a shared secret. It failed three ways in two days: a
 * Windows editor wrote CRLF into the crontab and every job silently stopped for
 * twenty hours; the crontab hard-coded `http://core:3000`, so moving Core would
 * have killed it anyway; and every failure was a log line in a container nobody
 * reads. (docs/PLAN_260731_DEPLOY_JOBS_ENVIRONMENTS.md, FOOTGUNS 2.7c)
 *
 * Here the schedule lives in the app, runs wherever the app runs, and every
 * attempt is a row in `payload-jobs`.
 *
 * ponytail: the tasks CALL the existing endpoint handlers rather than the plan's
 * "extract each body into a shared function" — same no-HTTP, no-duplication
 * result for ~40 lines instead of ten refactors. A `PayloadHandler` here only
 * ever touches `req.payload`, `req.headers` and `req.url`, so a synthetic req
 * over the real one is enough. If a handler ever grows a dependency on the HTTP
 * layer proper, extract that one.
 */
import type { PayloadRequest, TaskConfig } from 'payload'
import type { PayloadHandler } from 'payload'

import { chronicleCronTickHandler } from '@/endpoints/chronicle-ops'
import { connectorHealthCronHandler } from '@/endpoints/connector-health-cron'
import { eventsCompleteCronHandler } from '@/endpoints/events-complete-cron'
import { federationHeartbeatCronHandler } from '@/endpoints/federation-heartbeat-cron'
import { healStalledMessagesHandler } from '@/endpoints/heal-stalled-messages'
import { logConsolidateHandler } from '@/endpoints/log-consolidate'
import { notificationsPollHandler } from '@/endpoints/notifications-poll'
import { sequenceTickHandler } from '@/endpoints/sequence-tick'
import { solvencyBriefingHandler } from '@/endpoints/solvency-briefing'
import { spacesDigestCronHandler } from '@/endpoints/spaces-notifications'
import { verifyOnboardingHandler } from '@/endpoints/verify-onboarding'
import { youtubePollHandler } from '@/endpoints/youtube-poll'
import { harvesterCronHandler } from '@/endpoints/video-harvester-ops'
import { getSetting, setSetting } from '@/services/SettingService'
import {
  formatDurationMs,
  getScheduledJobDef,
  isJobResponseNoop,
  parseJobState,
  shouldRunJobNow,
  summarizeJobResponse,
} from '@/utilities/scheduledJobs'
import { AI_BUS_SPACE_SLUG } from '@/utilities/ensureSystemSpace'
import { createSystemActionContent } from '@/utilities/messageContent'
import { logError } from '@/utilities/logError'

/** One queue. The per-task `schedule` below is what actually spaces them out. */
export const CRON_QUEUE = 'cron'

const JOBS_SCOPE = { entityName: 'ScheduledJobs', entityId: 'global' }

/** Maps Payload cron task slugs onto canonical SCHEDULED_JOBS_REGISTRY IDs. */
const CRON_SLUG_TO_JOB_ID: Record<string, string> = {
  'connector-health': 'connector-health-cron',
  'events-complete': 'events-complete-cron',
}

/**
 * Run a normal endpoint handler in-process, gated by SettingService pause &
 * editable cadence overrides (`ScheduledJobs / global`).
 *
 * `Object.create(req)` rather than a spread: the job's real req stays on the
 * prototype chain (payload, transactionID, locale, …) and we only shadow the two
 * things the handlers read off the HTTP layer.
 */
/**
 * Post a concise completion summary to the AI Bus `scheduler` channel.
 * Lazily ensures the `scheduler` channel row exists on the AI Bus space; strictly non-fatal.
 */
export async function emitSchedulerReport(
  req: PayloadRequest,
  opts: {
    tenantId: number | string
    jobId: string
    jobName: string
    durationMs: number
    summary: string
    body: Record<string, unknown>
    status?: 'ok' | 'error'
    triggeredBy?: string
  },
): Promise<void> {
  try {
    const spaces = await req.payload.find({
      collection: 'spaces',
      where: {
        and: [
          { tenant: { equals: Number(opts.tenantId) } },
          {
            or: [
              { slug: { equals: AI_BUS_SPACE_SLUG } },
              { slug: { contains: 'ai-bus' } },
              { name: { contains: 'AI Bus' } },
            ],
          },
        ],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    const aiBusSpace = spaces.docs?.[0]
    if (!aiBusSpace) return

    const existingCh = await req.payload.find({
      collection: 'channels',
      where: {
        and: [
          { space: { equals: aiBusSpace.id } },
          { slug: { equals: 'scheduler' } },
        ],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    let channelId: number | string | undefined = existingCh.docs?.[0]?.id
    if (!channelId) {
      const created = await req.payload.create({
        collection: 'channels',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        data: {
          name: 'Scheduler',
          slug: 'scheduler',
          description: 'Scheduled job run reports — cron completions and batch progress',
          type: 'general',
          isDefault: false,
          space: aiBusSpace.id,
          tenant: Number(opts.tenantId),
        } as any,
        overrideAccess: true,
      })
      channelId = created.id
    }

    const icon = opts.status === 'error' ? '🚨' : '⏱️'
    const triggerTag = opts.triggeredBy ? ` [${opts.triggeredBy}]` : ''
    const line = `${icon} **${opts.jobName}** (\`${opts.jobId}\`)${triggerTag} finished in ${formatDurationMs(opts.durationMs)} — ${opts.summary}`
    const content = createSystemActionContent(line, {
      type: 'scheduler_report',
      jobId: opts.jobId,
      jobName: opts.jobName,
      status: opts.status || 'ok',
      triggeredBy: opts.triggeredBy || 'cron',
      durationMs: opts.durationMs,
      summary: opts.summary,
      output: opts.body,
    })

    await req.payload.create({
      collection: 'messages',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      data: {
        content,
        space: aiBusSpace.id,
        channel: 'scheduler',
        channelRef: channelId,
        messageType: 'system',
        visibility: 'tenant',
        priority: opts.status === 'error' ? 'high' : 'normal',
        metadata: {
          source: `cron/${opts.jobId}`,
          jobId: opts.jobId,
          status: opts.status || 'ok',
          triggeredBy: opts.triggeredBy || 'cron',
          durationMs: opts.durationMs,
        },
        tenant: Number(opts.tenantId),
      } as any,
      overrideAccess: true,
    })
  } catch {
    // Non-fatal — never fail a completed cron job because AI Bus reporting errored
  }
}

export const callHandler = async (
  handler: PayloadHandler,
  req: PayloadRequest,
  path: string,
  slug?: string,
): Promise<{ output: Record<string, unknown> }> => {
  const jobId = slug ? CRON_SLUG_TO_JOB_ID[slug] || slug : undefined
  const def = jobId ? getScheduledJobDef(jobId) : undefined

  // Runtime pause & interval gate from SettingService (editable via UI or LEO)
  if (def) {
    try {
      const raw = await getSetting(req.payload, JOBS_SCOPE, `job:${def.id}`)
      const state = parseJobState(raw, def)
      const gate = shouldRunJobNow(state, def)
      if (!gate.run) {
        return {
          output: {
            skipped: true,
            reason: gate.reason,
            nextDueInMin: gate.nextDueInMin ?? null,
          },
        }
      }
    } catch {
      // Never block cron execution if settings lookup transiently fails
    }
  }

  const secret = process.env.CRON_SECRET
  if (!secret) {
    // Loud, not silent: three of these handlers 403 without it, and a job row
    // that says why beats four that say "Forbidden".
    await logError({
      source: `cron/${jobId || slug || path}`,
      message: 'CRON_SECRET is not set — scheduled tasks cannot authenticate',
      tenantId: 1,
    })
    throw new Error('CRON_SECRET is not set — scheduled tasks cannot authenticate')
  }

  const cronReq = Object.create(req) as PayloadRequest
  Object.assign(cronReq, {
    headers: new Headers({ authorization: `Bearer ${secret}` }),
    url: `http://localhost${path}`,
  })

  const startedAt = Date.now()
  let res: Response
  try {
    res = await handler(cronReq)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    await logError({
      source: `cron/${jobId || slug || path}`,
      message: `Unhandled error in ${path}: ${msg}`,
      details: err instanceof Error ? err.stack : undefined,
      url: path,
      tenantId: 1,
    })
    throw err
  }

  const durationMs = Date.now() - startedAt
  const text = await res.text().catch(() => '')
  let body: Record<string, unknown> = {}
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {}
  } catch {
    body = { raw: text.slice(0, 240) }
  }
  const summary = summarizeJobResponse(res.status, text)

  let platformTenantId: number | string = 1
  try {
    const firstTenant = await req.payload.find({
      collection: 'tenants',
      limit: 1,
      depth: 0,
      overrideAccess: true,
      req,
    })
    platformTenantId = (firstTenant.docs?.[0] as { id?: number | string } | undefined)?.id ?? 1
  } catch {
    platformTenantId = 1
  }

  // Record live run telemetry into SettingService so UI & LEO stay in sync
  if (def) {
    try {
      const raw = await getSetting(req.payload, JOBS_SCOPE, `job:${def.id}`)
      const current = parseJobState(raw, def)
      await setSetting(
        req.payload,
        { ...JOBS_SCOPE, tenantId: platformTenantId },
        `job:${def.id}`,
        JSON.stringify({
          ...current,
          lastRunAt: new Date().toISOString(),
          lastStatus: res.ok ? 'ok' : 'error',
          lastDurationMs: durationMs,
          lastSummary: summary,
          runCount: current.runCount + 1,
          lastRunBy: 'cron',
        }),
        { isPrivate: true },
      )
    } catch {
      // Telemetry write failure is non-fatal
    }
  }

  if (!res.ok) {
    const errMsg = `${path} → ${res.status}: ${JSON.stringify(body).slice(0, 500)}`
    await logError({
      source: `cron/${jobId || slug || path}`,
      message: errMsg,
      details: text.slice(0, 1500),
      statusCode: res.status,
      url: path,
      tenantId: platformTenantId,
    })
    // Throwing is what puts it in `payload-jobs` as a failure instead of a
    // completed job whose output nobody reads.
    throw new Error(errMsg)
  }

  // Post commensurate completion report to AI Bus -> scheduler (respecting quietOnNoop)
  const shouldSilence = Boolean(def?.quietOnNoop && isJobResponseNoop(body))
  if (!shouldSilence) {
    await emitSchedulerReport(req, {
      tenantId: platformTenantId,
      jobId: jobId || slug || path,
      jobName: def?.name || slug || path,
      durationMs,
      summary,
      body,
    })
  }

  return { output: body }
}

type CronSpec = {
  /** Six fields: second minute hour day month weekday. */
  cron: string
  handler: PayloadHandler
  /** Path + query, exactly as the crontab called it. */
  path: string
  retries?: number
  slug: string
}

const SPECS: CronSpec[] = [
  { cron:'0 10 12 * * *', handler:seoReport, path:'/api/guardian/seo/daily', retries:1, slug:'guardian-seo' },
  // — every 5 minutes ————————————————————————————————————————————————
  // heal-stalled ran every minute in the crontab; its threshold is 10 minutes,
  // so every 5 is the same watchdog for a fifth of the queries.
  {
    cron: '0 */5 * * * *',
    handler: healStalledMessagesHandler,
    path: '/api/message-ops/heal-stalled',
    slug: 'heal-stalled-messages',
  },
  {
    cron: '0 */5 * * * *',
    handler: sequenceTickHandler,
    path: '/api/sequence-ops/tick',
    slug: 'sequence-tick',
  },
  {
    cron: '0 */5 * * * *',
    handler: federationHeartbeatCronHandler,
    path: '/api/federation/heartbeat-cron',
    slug: 'federation-heartbeat',
  },
  {
    cron: '0 */5 * * * *',
    handler: notificationsPollHandler,
    path: '/api/notifications/poll',
    slug: 'notifications-poll',
  },

  // — hourly ——————————————————————————————————————————————————————————
  {
    cron: '0 17,47 * * * *',
    handler: connectorHealthCronHandler,
    path: '/api/connector-ops/health',
    retries: 2,
    slug: 'connector-health',
  },
  {
    cron: '0 22 * * * *',
    handler: eventsCompleteCronHandler,
    path: '/api/event-ops/complete',
    retries: 2,
    slug: 'events-complete',
  },
  {
    cron: '0 7 * * * *',
    handler: youtubePollHandler,
    path: '/api/youtube/poll',
    retries: 2,
    slug: 'youtube-poll',
  },
  {
    // Ticks hourly; gated by SettingService `video-harvester` cadence (default: Daily / 1440m)
    cron: '0 35 * * * *',
    handler: harvesterCronHandler,
    path: '/api/harvester-ops/cron',
    retries: 1,
    slug: 'video-harvester',
  },
  {
    // Ticks hourly; gated by SettingService `spaces-digest` cadence (default: Daily / 1440m)
    cron: '0 15 * * * *',
    handler: spacesDigestCronHandler,
    path: '/api/spaces-ops/digest-cron',
    retries: 2,
    slug: 'spaces-digest',
  },

  // — daily ———————————————————————————————————————————————————————————
  {
    cron: '0 0 3 * * *',
    handler: verifyOnboardingHandler,
    path: '/api/provision-ops/verify-onboarding?all=1',
    retries: 2,
    slug: 'verify-onboarding',
  },
  {
    cron: '0 30 3 * * *',
    handler: logConsolidateHandler,
    path: '/api/log-ops/consolidate',
    retries: 2,
    slug: 'log-consolidate',
  },
  {
    cron: '0 0 13 * * *',
    handler: solvencyBriefingHandler,
    path: '/api/solvency-ops/briefing',
    retries: 2,
    slug: 'solvency-briefing',
  },
  {
    // Paused by default in SCHEDULED_JOBS_REGISTRY; enable in /dashboard/admin/jobs to run hands-free.
    cron: '0 */15 * * * *',
    handler: chronicleCronTickHandler,
    path: '/api/provision-ops/chronicle/cron-tick',
    retries: 1,
    slug: 'chronicler-batch',
  },

  // NOT scheduled: `/api/email/poll` (every 2 min in the crontab).
  //
  // Its 500 turned out to be "nobody configured inbound email" wearing a server
  // error's clothes — fixed, it now answers 200 with `configured: false`. It
  // still stays out of the queue, for a different reason: the moment a mailbox
  // IS configured, this endpoint replies to every unseen message in it. Inbound
  // email has been dark long enough that the first poll would answer a backlog,
  // as LEO, to real people. Run it by hand once, with the inbox in front of you,
  // and add it here when the first run is boring.
]

/**
 * The one scheduled job that is not an endpoint.
 *
 * Anonymous chat that persists is anonymous chat that accumulates — every bot,
 * every bored passer-by. Claimed conversations have already left (they moved
 * into a real DM on sign-up), so anything still carrying a `visitor-` slug after
 * 30 days is by definition nobody's. There is no HTTP surface for this because
 * nothing but the schedule should ever fire it.
 */
const visitorSweepTask: TaskConfig<any> = {
  slug: 'visitor-sweep',
  label: 'visitor-sweep',
  handler: async ({ req }) => {
    const { sweepExpiredVisitorChannels } = await import('@/utilities/visitorChannels')
    return { output: await sweepExpiredVisitorChannels(req.payload) }
  },
  schedule: [{ cron: '0 45 4 * * *', queue: CRON_QUEUE }],
} as TaskConfig<any>

const cloudflareTask: TaskConfig<any> = {
  slug: 'guardian-cloudflare',
  label: 'Guardian • Cloudflare Security Events',
  handler: async ({ req }) => {
    const { syncCloudflare } = await import('@/services/cloudflareGuardian')
    return { output: await syncCloudflare(req.payload) }
  },
  retries: 1,
  schedule: [{ cron: '0 7 * * * *', queue: CRON_QUEUE }],
} as TaskConfig<any>

// Independent from the publishing harvester. Profile enablement is checked by refreshResearch.
const uapLikesTask: TaskConfig<any> = {
  slug: 'uap-likes',
  label: 'UAP · private liked video research',
  handler: async ({req}) => {
    const {refreshResearch}=await import('@/services/researchDesk')
    const result=await refreshResearch(req.payload)
    return {output:result || {skipped:true}}
  },
  retries: 1,
  schedule:[{cron:'0 32 4 * * *',queue:CRON_QUEUE}],
} as TaskConfig<any>

export const cronTasks: TaskConfig<any>[] = (SPECS.map((spec) => ({
  slug: spec.slug,
  handler: async ({ req }) => callHandler(spec.handler, req, spec.path, spec.slug),
  label: spec.slug,
  retries: spec.retries,
  schedule: [{ cron: spec.cron, queue: CRON_QUEUE }],
})) as TaskConfig<any>[]).concat(visitorSweepTask, cloudflareTask, uapLikesTask)
