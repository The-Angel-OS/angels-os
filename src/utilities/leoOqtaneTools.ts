/**
 * LEO Oqtane Management & Site Maintenance Tools
 *
 * Gives LEO first-class internal control over the Oqtane Management Suite
 * (#21.1–#21.7) and recurring site maintenance without bloating leo-data-tools.ts:
 *
 *   1. `manage_scheduled_jobs` (platform standing) — list all 11 recurring cron jobs,
 *      toggle enable/pause, trigger Run Now (youtube-poll, sequence-tick, etc.),
 *      or run `prune_logs` (prune bots, aged site_visits, and aged payload_jobs).
 *   2. `manage_recycle_bin` (manager standing) — Dr. Crusher's Healing Wand:
 *      list deleted Pages/Posts/Products/Spaces, 1-click restore, or purge.
 *   3. `manage_portal_ops` (manager standing) — list/create/delete 301 Redirects,
 *      set Role x Permission Matrix rules, or summarize the portal Site Blueprint.
 */
import type Anthropic from '@anthropic-ai/sdk'
import type { Payload } from 'payload'

import { getSetting, getSettings, setSetting } from '@/services/SettingService'
import {
  buildJobView,
  formatDurationMs,
  formatIntervalLabel,
  getScheduledJobDef,
  mergeJobStates,
  parseJobState,
  resolveIntervalMinutes,
  summarizeJobResponse,
} from '@/utilities/scheduledJobs'
import {
  deleteRecycleBinEntry,
  getRecycleBinEntry,
  listRecycleBinEntries,
  sanitizeDocForRestore,
  VALID_RECYCLE_COLLECTIONS,
  type RecycleCollection,
} from '@/utilities/recycleBin'
const VALID_ENTITY_NAMES = new Set(['page', 'space', 'applet'])
const VALID_PERMISSIONS = new Set(['View', 'Edit', 'Manage'])
const VALID_ROLES = new Set([
  'All Users',
  'Registered Users',
  'tenant_member',
  'tenant_manager',
  'tenant_admin',
])

function normalizeRedirectFrom(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  if (withSlash.includes('..') || /\s/.test(withSlash)) return null
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '').toLowerCase() : '/'
}

function isValidRedirectTarget(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  if (trimmed.startsWith('/')) return !/\s/.test(trimmed)
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}
const JOBS_SCOPE = { entityName: 'ScheduledJobs', entityId: 'global' }

type CronHandler = (req: never) => Promise<Response>

async function loadJobHandler(jobId: string): Promise<CronHandler | null> {
  switch (jobId) {
    case 'sequence-tick':
      return (await import('@/endpoints/sequence-tick')).sequenceTickHandler as CronHandler
    case 'youtube-poll':
      return (await import('@/endpoints/youtube-poll')).youtubePollHandler as CronHandler
    case 'spaces-digest':
      return (await import('@/endpoints/spaces-notifications')).spacesDigestCronHandler as CronHandler
    case 'email-poll':
      return (await import('@/endpoints/email-poll')).emailPollHandler as CronHandler
    case 'connector-health-cron':
      return (await import('@/endpoints/connector-health-cron')).connectorHealthCronHandler as CronHandler
    case 'events-complete-cron':
      return (await import('@/endpoints/events-complete-cron')).eventsCompleteCronHandler as CronHandler
    case 'heal-stalled-messages':
      return (await import('@/endpoints/heal-stalled-messages')).healStalledMessagesHandler as CronHandler
    case 'federation-heartbeat':
      return (await import('@/endpoints/federation-heartbeat-cron')).federationHeartbeatCronHandler as CronHandler
    case 'notifications-poll':
      return (await import('@/endpoints/notifications-poll')).notificationsPollHandler as CronHandler
    case 'verify-onboarding':
      return (await import('@/endpoints/verify-onboarding')).verifyOnboardingHandler as CronHandler
    case 'solvency-briefing':
      return (await import('@/endpoints/solvency-briefing')).solvencyBriefingHandler as CronHandler
    case 'log-consolidate':
      return (await import('@/endpoints/log-consolidate')).logConsolidateHandler as CronHandler
    default:
      return null
  }
}

export const OQTANE_TOOLS: Anthropic.Tool[] = [
  {
    name: 'manage_scheduled_jobs',
    description:
      'Inspect, enable/pause, change cadence/schedule (5m, 15m, 30m, hourly, 6h, 12h, daily, weekly, or custom intervalMinutes), or run Angel OS scheduled cron jobs (youtube-poll, spaces-digest, sequence-tick, log-consolidate, connector-health-cron, events-complete-cron, heal-stalled-messages, etc.) and run site maintenance (prune bot site_visits, aged application logs, and aged payload_jobs). Platform admin only.',
    input_schema: {
      type: 'object' as const,
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'toggle', 'set_schedule', 'run', 'prune_logs'],
          description: 'Action to perform.',
        },
        jobId: {
          type: 'string',
          description: 'Job slug (required for toggle/set_schedule/run), e.g. "youtube-poll", "spaces-digest", "sequence-tick", "log-consolidate".',
        },
        enabled: {
          type: 'boolean',
          description: 'Desired enabled state (for action="toggle").',
        },
        preset: {
          type: 'string',
          enum: ['5m', '10m', '15m', '30m', 'hourly', '6h', '12h', 'daily', 'weekly', 'default'],
          description: 'Schedule cadence preset (for action="set_schedule").',
        },
        intervalMinutes: {
          type: 'number',
          description: 'Optional custom cadence in minutes (5 to 43200) for action="set_schedule".',
        },
        pruneBotsNow: {
          type: 'boolean',
          description: 'When action="prune_logs", wipe all bot site_visits immediately.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_recycle_bin',
    description:
      "Manage this portal's soft-delete Recycle Bin (Dr. Crusher's Healing Wand): list recently deleted Pages, Posts, Products, or Spaces, restore a deleted item in one step, or permanently purge it.",
    input_schema: {
      type: 'object' as const,
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'restore', 'purge'],
          description: 'Action to perform on the portal Recycle Bin.',
        },
        collection: {
          type: 'string',
          enum: ['all', 'pages', 'posts', 'products', 'spaces'],
          description: 'Optional collection filter for action="list".',
        },
        trashId: {
          type: 'string',
          description: 'Trash entry ID from action="list" (required for restore/purge).',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_portal_ops',
    description:
      'Manage portal URL Redirects (301/302), Role x Permission Matrix rules (View/Edit/Manage for Pages, Spaces, Applets), or summarize the portal Site Blueprint.',
    input_schema: {
      type: 'object' as const,
      properties: {
        action: {
          type: 'string',
          enum: ['list_redirects', 'create_redirect', 'delete_redirect', 'set_permission', 'blueprint_summary'],
          description: 'Portal operations action.',
        },
        from: { type: 'string', description: 'Source path starting with / (for create_redirect).' },
        toUrl: { type: 'string', description: 'Destination path or https:// URL (for create_redirect).' },
        note: { type: 'string', description: 'Optional note (for create_redirect).' },
        redirectId: { type: 'string', description: 'Redirect ID (for delete_redirect).' },
        entityName: { type: 'string', enum: ['page', 'space', 'applet'], description: 'For set_permission.' },
        entityId: { type: 'string', description: 'Entity ID (for set_permission).' },
        roleName: { type: 'string', description: 'Role name, e.g. "All Users", "Registered Users", "tenant_member", "tenant_manager".' },
        permissionName: { type: 'string', enum: ['View', 'Edit', 'Manage'], description: 'Permission name.' },
        state: { type: 'string', enum: ['inherit', 'allow', 'deny'], description: 'Desired permission state.' },
      },
      required: ['action'],
    },
  },
]

export async function executeOqtaneTool(
  toolName: string,
  payload: Payload,
  input: Record<string, unknown>,
  ctx: { tenantId?: number | string; userId?: number | string },
): Promise<string | null> {
  if (toolName === 'manage_scheduled_jobs') {
    return handleManageScheduledJobs(payload, input, ctx)
  }
  if (toolName === 'manage_recycle_bin') {
    return handleManageRecycleBin(payload, input, ctx)
  }
  if (toolName === 'manage_portal_ops') {
    return handleManagePortalOps(payload, input, ctx)
  }
  return null
}

async function handleManageScheduledJobs(
  payload: Payload,
  input: Record<string, unknown>,
  ctx: { tenantId?: number | string; userId?: number | string },
): Promise<string> {
  const action = String(input.action || 'list')
  const tenantId = ctx.tenantId ?? 1

  if (action === 'list') {
    const saved = await getSettings(payload, JOBS_SCOPE, { includePrivate: true })
    const jobs = mergeJobStates(saved)
    const lines = jobs.map(
      (j) =>
        `- **${j.id}** (${j.name}) · ${j.enabled ? 'Enabled' : 'Paused'} · ${j.scheduleLabel} · Last: ${j.lastStatus}${j.lastDurationMs != null ? ` (${formatDurationMs(j.lastDurationMs)})` : ''}`,
    )
    return `Scheduled Jobs (${jobs.length}):\n${lines.join('\n')}`
  }

  if (action === 'toggle') {
    const jobId = String(input.jobId || '').trim()
    const def = getScheduledJobDef(jobId)
    if (!def) return `Unknown job "${jobId}". Run action="list" to see valid job IDs.`
    if (typeof input.enabled !== 'boolean') return '`enabled` (true/false) is required.'
    const raw = await getSetting(payload, JOBS_SCOPE, `job:${def.id}`)
    const current = parseJobState(raw, def)
    await setSetting(
      payload,
      { ...JOBS_SCOPE, tenantId },
      `job:${def.id}`,
      JSON.stringify({ ...current, enabled: input.enabled }),
      { isPrivate: true },
    )
    return `Scheduled job **${def.id}** (${def.name}) is now **${input.enabled ? 'Enabled' : 'Paused'}**.`
  }

  if (action === 'set_schedule') {
    const jobId = String(input.jobId || '').trim()
    const def = getScheduledJobDef(jobId)
    if (!def) return `Unknown job "${jobId}". Run action="list" to see valid job IDs.`
    const resolved = resolveIntervalMinutes({
      preset: input.preset,
      intervalMinutes: input.intervalMinutes,
    })
    if (resolved === null) {
      return 'Provide a valid `preset` (5m, 10m, 15m, 30m, hourly, 6h, 12h, daily, weekly, default) or `intervalMinutes` (5..43200).'
    }
    const nextInterval = resolved === 0 ? null : resolved
    const raw = await getSetting(payload, JOBS_SCOPE, `job:${def.id}`)
    const current = parseJobState(raw, def)
    const nextState = { ...current, intervalMinutes: nextInterval }
    await setSetting(
      payload,
      { ...JOBS_SCOPE, tenantId },
      `job:${def.id}`,
      JSON.stringify(nextState),
      { isPrivate: true },
    )
    const view = buildJobView(def, nextState)
    return `Scheduled job **${def.id}** (${def.name}) cadence updated to **${view.scheduleLabel}** (${view.effectiveIntervalMinutes} min${nextInterval === null ? ', restored to default' : ''}). Changes take effect immediately on the next cron tick.`
  }

  const jobId = action === 'prune_logs' ? 'log-consolidate' : String(input.jobId || '').trim()
  const def = getScheduledJobDef(jobId)
  const handler = def ? await loadJobHandler(jobId) : null
  if (!def || !handler) return `Unknown job "${jobId}". Run action="list" to see valid job IDs.`

  const secret = process.env.CRON_SECRET || ''
  const url = new URL(def.endpointPath, 'http://localhost')
  if (action === 'prune_logs' && input.pruneBotsNow !== false) {
    url.searchParams.set('pruneBotsNow', 'true')
  }
  if (secret) url.searchParams.set('key', secret)

  const startedAt = Date.now()
  const syntheticReq = {
    payload,
    url: url.toString(),
    method: def.method,
    headers: new Headers(secret ? { authorization: `Bearer ${secret}` } : {}),
    user: ctx.userId ? { id: ctx.userId, roles: ['super_admin'] } : undefined,
    json: async () => ({}),
  }

  try {
    const res = await handler(syntheticReq as never)
    const text = await res.text().catch(() => '')
    const durationMs = Date.now() - startedAt
    const summary = summarizeJobResponse(res.status, text)

    const raw = await getSetting(payload, JOBS_SCOPE, `job:${def.id}`)
    const current = parseJobState(raw, def)
    await setSetting(
      payload,
      { ...JOBS_SCOPE, tenantId },
      `job:${def.id}`,
      JSON.stringify({
        ...current,
        lastRunAt: new Date().toISOString(),
        lastStatus: res.ok ? 'ok' : 'error',
        lastDurationMs: durationMs,
        lastSummary: summary,
        runCount: current.runCount + 1,
        lastRunBy: 'LEO',
      }),
      { isPrivate: true },
    )
    return `Ran **${def.id}** in ${formatDurationMs(durationMs)} — ${summary}`
  } catch (err) {
    return `Failed running **${def.id}**: ${err instanceof Error ? err.message : String(err)}`
  }
}

async function handleManageRecycleBin(
  payload: Payload,
  input: Record<string, unknown>,
  ctx: { tenantId?: number | string },
): Promise<string> {
  const tenantId = ctx.tenantId
  if (tenantId == null) return 'No portal context available for Recycle Bin.'
  const action = String(input.action || 'list')

  if (action === 'list') {
    const rawCol = String(input.collection || 'all')
    const filter: RecycleCollection | 'all' =
      rawCol === 'all' || VALID_RECYCLE_COLLECTIONS.has(rawCol)
        ? (rawCol as RecycleCollection | 'all')
        : 'all'
    const items = await listRecycleBinEntries(payload, tenantId, filter)
    if (items.length === 0) return 'The Recycle Bin is empty for this portal.'
    const lines = items
      .slice(0, 20)
      .map((i) => `- \`${i.trashId}\` · **${i.title}** (${i.collection}${i.slug ? `, /${i.slug}` : ''}) · deleted ${i.deletedAt}`)
    return `Recycle Bin (${items.length} item${items.length !== 1 ? 's' : ''}):\n${lines.join('\n')}`
  }

  const trashId = String(input.trashId || '').trim()
  if (!trashId) return '`trashId` is required. Call action="list" first to get the trashId.'

  const entry = await getRecycleBinEntry(payload, tenantId, trashId)
  if (!entry) return `No Recycle Bin item found with trashId "${trashId}" in this portal.`

  if (action === 'purge') {
    await deleteRecycleBinEntry(payload, tenantId, trashId)
    return `Permanently purged "${entry.title}" (${entry.collection}) from the Recycle Bin.`
  }

  // Restore (Dr. Crusher's Healing Wand)
  let slugSuffix: string | undefined
  if (entry.slug) {
    const dup = await payload.find({
      collection: entry.collection,
      where: { and: [{ tenant: { equals: tenantId } }, { slug: { equals: entry.slug } }] },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    if ((dup.docs || []).length > 0) {
      slugSuffix = `restored-${Date.now().toString(36).slice(-4)}`
    }
  }
  const restoreData = sanitizeDocForRestore(entry.doc, tenantId, { slugSuffix })
  const created = (await payload.create({
    collection: entry.collection,
    data: restoreData as never,
    overrideAccess: true,
  })) as { id: string | number; slug?: string }

  await deleteRecycleBinEntry(payload, tenantId, trashId)
  return `Restored **${entry.title}** back to \`${entry.collection}\` (new ID: ${created.id}${created.slug ? `, /${created.slug}` : ''}).`
}

async function handleManagePortalOps(
  payload: Payload,
  input: Record<string, unknown>,
  ctx: { tenantId?: number | string },
): Promise<string> {
  const tenantId = ctx.tenantId
  if (tenantId == null) return 'No portal context available.'
  const tenantVal = typeof tenantId === 'string' && /^\d+$/.test(tenantId) ? Number(tenantId) : tenantId
  const action = String(input.action || '')

  if (action === 'list_redirects') {
    const res = await payload.find({
      collection: 'redirects' as never,
      where: { tenant: { equals: tenantVal } } as never,
      limit: 50,
      depth: 0,
      sort: '-updatedAt',
      overrideAccess: true,
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const docs = (res.docs || []) as any[]
    if (docs.length === 0) return 'No URL redirects are configured for this portal yet.'
    return `URL Redirects (${res.totalDocs}):\n${docs
      .map((d) => `- #${d.id}: \`${d.from}\` → \`${d.to}\`${d.enabled === false ? ' (paused)' : ''}`)
      .join('\n')}`
  }

  if (action === 'create_redirect') {
    const from = normalizeRedirectFrom(String(input.from || ''))
    const toUrl = String(input.toUrl || '').trim()
    if (!from) return 'Provide a valid `from` path starting with `/`.'
    if (!isValidRedirectTarget(toUrl)) return 'Provide a valid `toUrl` (relative `/path` or `https://...`).'
    const created = (await payload.create({
      collection: 'redirects' as never,
      data: {
        tenant: tenantVal,
        from,
        to: toUrl,
        enabled: true,
        ...(input.note ? { note: String(input.note).slice(0, 200) } : {}),
      } as never,
      overrideAccess: true,
    })) as { id: string | number }
    return `Created 301 redirect #${created.id}: \`${from}\` → \`${toUrl}\`.`
  }

  if (action === 'delete_redirect') {
    const rid = input.redirectId
    if (!rid) return '`redirectId` is required.'
    const existing = await payload.find({
      collection: 'redirects' as never,
      where: {
        and: [
          { id: { equals: /^\d+$/.test(String(rid)) ? Number(rid) : String(rid) } },
          { tenant: { equals: tenantVal } },
        ],
      } as never,
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    if ((existing.docs || []).length === 0) return `Redirect #${String(rid)} not found in this portal.`
    await payload.delete({
      collection: 'redirects' as never,
      id: (existing.docs[0] as { id: string | number }).id,
      overrideAccess: true,
    })
    return `Deleted redirect #${String(rid)}.`
  }

  if (action === 'set_permission') {
    const entityName = String(input.entityName || '')
    const entityId = String(input.entityId || '').trim()
    const roleName = String(input.roleName || '').trim()
    const permissionName = String(input.permissionName || '').trim()
    const state = String(input.state || '').trim()
    if (!VALID_ENTITY_NAMES.has(entityName)) return `Invalid entityName: ${entityName}`
    if (!entityId) return '`entityId` is required.'
    if (!VALID_ROLES.has(roleName)) return `Invalid roleName: ${roleName}`
    if (!VALID_PERMISSIONS.has(permissionName)) return `Invalid permissionName: ${permissionName}`
    if (state !== 'inherit' && state !== 'allow' && state !== 'deny') return '`state` must be inherit, allow, or deny.'

    const existing = await payload.find({
      collection: 'permissions',
      where: {
        and: [
          { tenant: { equals: tenantVal } },
          { entityName: { equals: entityName } },
          { entityId: { equals: entityId } },
          { roleName: { equals: roleName } },
          { permissionName: { equals: permissionName } },
        ],
      },
      limit: 5,
      depth: 0,
      overrideAccess: true,
    })
    if (state === 'inherit') {
      for (const doc of existing.docs as Array<{ id: string | number }>) {
        await payload.delete({ collection: 'permissions', id: doc.id, overrideAccess: true })
      }
      return `Reset permission ${entityName}:${entityId} · ${roleName} · ${permissionName} back to **inherit (default)**.`
    }
    const isAuthorized = state === 'allow'
    const first = existing.docs?.[0] as { id: string | number } | undefined
    if (first) {
      await payload.update({ collection: 'permissions', id: first.id, data: { isAuthorized }, overrideAccess: true })
    } else {
      await payload.create({
        collection: 'permissions',
        data: { tenant: tenantVal, entityName, entityId, roleName, permissionName, isAuthorized } as never,
        overrideAccess: true,
      })
    }
    return `Updated permission ${entityName}:${entityId} · ${roleName} · ${permissionName} → **${state.toUpperCase()}**.`
  }

  if (action === 'blueprint_summary') {
    const [pagesCount, spacesCount, connectorsCount] = await Promise.all([
      payload.count({ collection: 'pages', where: { tenant: { equals: tenantVal } }, overrideAccess: true }),
      payload.count({ collection: 'spaces', where: { tenant: { equals: tenantVal } }, overrideAccess: true }),
      payload.count({ collection: 'connectors', where: { tenant: { equals: tenantVal } }, overrideAccess: true }),
    ])
    return `Portal Blueprint Ready: ${pagesCount.totalDocs} pages, ${spacesCount.totalDocs} spaces, ${connectorsCount.totalDocs} connectors. Download or clone the full JSON at /dashboard/admin/templates.`
  }

  return `Unsupported manage_portal_ops action: "${action}".`
}
