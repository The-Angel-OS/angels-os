import {researchAlerts} from '@/services/researchSignals'
/**
 * Native Gotify-Free Owner Alert Bus for Nimue & Angel OS Core.
 *
 *   GET  /api/alerts-ops/feed?since=<iso>&limit=20
 *     Returns real-time owner alerts (LEO handoffs, visitor chats, proactive
 *     notify_owner pings, and unresolved system errors) for the signed-in
 *     portal owner's active tenant — zero third-party services, zero DB migrations.
 *
 *   POST /api/alerts-ops/push
 *     Allows an authenticated portal owner to fire a test or custom alert into
 *     their Nimue notification feed.
 */
import type { PayloadHandler } from 'payload'
import { canManagePortal } from '@/utilities/canManagePortal'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { applyRateLimit } from '@/utilities/apiRateLimiter'

export interface OwnerAlertItem {
  id: string
  kind: 'owner-alert' | 'visitor-chat' | 'leo-handoff' | 'system-error'
  priority: 'normal' | 'high' | 'critical'
  title: string
  message: string
  source: string
  deepLink: string
  tenantId: number | string | null
  createdAt: string
}

const OWNER_ALERT_SOURCES = ['owner-alert', 'visitor-chat', 'leo-handoff']

function parseDetails(raw: unknown): Record<string, unknown> {
  if (!raw) return {}
  if (typeof raw === 'object') return raw as Record<string, unknown>
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
    } catch {
      return {}
    }
  }
  return {}
}

export const alertsFeedHandler: PayloadHandler = async (req) => {
  const { payload, headers } = req
  const { user } = await payload.auth({ headers })
  if (!user) return Response.json({ ok: false, error: 'Not authenticated' }, { status: 401 })

  const rateLimited = applyRateLimit(req, 'default')
  if (rateLimited) return rateLimited

  const url = new URL(req.url || 'http://localhost/api/alerts-ops/feed')
  const cursor = new Date().toISOString()
  const sinceParam = url.searchParams.get('since') || ''
  const limit = Math.max(1, Math.min(40, Number(url.searchParams.get('limit') || 20)))

  const { tenantId: headerTenantId } = await resolveTenantFromHeaders().catch(() => ({ tenantId: 1 }))
  const rawTenantId = url.searchParams.get('tenantId') || headerTenantId || 1
  const tenantId: number | string = Number.isFinite(Number(rawTenantId))
    ? Number(rawTenantId)
    : String(rawTenantId)

  const allowed = await canManagePortal(payload, user, tenantId)
  if (!allowed) {
    return Response.json({ ok: true, serverTime: new Date().toISOString(), alerts: [] })
  }

  const whereClauses: Record<string, unknown>[] = [
    {
      or: [
        { source: { in: OWNER_ALERT_SOURCES } },
        {
          and: [
            { level: { in: ['error', 'fatal'] } },
            { resolved: { not_equals: true } },
          ],
        },
      ],
    },
  ]

  if (sinceParam) {
    const parsedSince = new Date(sinceParam)
    if (!Number.isNaN(parsedSince.getTime())) {
      whereClauses.push({ createdAt: { greater_than: parsedSince.toISOString() } })
    }
  }

  // Scope to active tenant (or platform-wide logs with null tenant for super_admin)
  const roles = Array.isArray((user as { roles?: string[] }).roles) ? (user as { roles?: string[] }).roles! : []
  const isSuperAdmin = roles.includes('super_admin')
  if (!isSuperAdmin) {
    whereClauses.push({ tenant: { equals: Number(tenantId) } })
  } else {
    whereClauses.push({
      or: [
        { tenant: { equals: Number(tenantId) } },
        { tenant: { exists: false } },
      ],
    })
  }

  try {
    const res = await payload.find({
      collection: 'application-logs' as any,
      where: { and: whereClauses } as any,
      sort: '-createdAt',
      limit,
      depth: 0,
      overrideAccess: true,
    })

    const alerts: OwnerAlertItem[] = (res.docs || []).map((doc: any) => {
      const src = String(doc.source || 'system')
      const lvl = String(doc.level || 'info').toLowerCase()
      const details = parseDetails(doc.details)
      const isAlertSrc = OWNER_ALERT_SOURCES.includes(src)
      const kind: OwnerAlertItem['kind'] =
        src === 'visitor-chat'
          ? 'visitor-chat'
          : src === 'leo-handoff'
            ? 'leo-handoff'
            : isAlertSrc
              ? 'owner-alert'
              : 'system-error'

      const priorityRaw = String(details.priority || '')
      const priority: OwnerAlertItem['priority'] =
        priorityRaw === 'critical' || lvl === 'fatal' || (!isAlertSrc && lvl === 'error')
          ? 'critical'
          : priorityRaw === 'high' || lvl === 'warning' || src === 'visitor-chat' || src === 'leo-handoff'
            ? 'high'
            : 'normal'

      const defaultTitle =
        kind === 'visitor-chat'
          ? 'Live Visitor on Portal'
          : kind === 'leo-handoff'
            ? 'LEO Requested Captain'
            : kind === 'owner-alert'
              ? 'Angel OS Alert'
              : `System Error · ${src}`

      const defaultLink = kind === 'system-error' ? '/?tab=ops' : '/browse'

      return {
        id: String(doc.id),
        kind,
        priority,
        title: String(details.title || defaultTitle).slice(0, 120),
        message: String(doc.message || '').slice(0, 320),
        source: src,
        deepLink: typeof details.deepLink === 'string' && details.deepLink.startsWith('/') ? details.deepLink : defaultLink,
        tenantId: doc.tenant ?? null,
        createdAt: String(doc.createdAt || new Date().toISOString()),
      }
    })

    const research=await researchAlerts(payload,Number(user.id),Number(tenantId),headers.get('host')||'',sinceParam,isSuperAdmin)
      .catch(()=>{payload.logger?.warn?.('Research notification check unavailable');return []})
    return Response.json({
      ok: true,
      serverTime: cursor,
      alerts: [...alerts.filter(a=>a.priority==='critical'),...research,...alerts.filter(a=>a.priority!=='critical')].slice(0,limit),
    },{headers:{'Cache-Control':'private, no-store'}})
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : 'Failed to load alerts feed' },
      { status: 500 },
    )
  }
}

export const alertsPushHandler: PayloadHandler = async (req) => {
  const { payload, headers } = req
  const { user } = await payload.auth({ headers })
  if (!user) return Response.json({ ok: false, error: 'Not authenticated' }, { status: 401 })

  const rateLimited = applyRateLimit(req, 'default')
  if (rateLimited) return rateLimited

  let body: Record<string, unknown> = {}
  try {
    body = (req.data as Record<string, unknown>) ?? ((await (req as unknown as Request).json()) as Record<string, unknown>)
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  const { tenantId: headerTenantId } = await resolveTenantFromHeaders().catch(() => ({ tenantId: 1 }))
  const rawTenantId = body.tenantId ?? headerTenantId ?? 1
  const tenantId: number | string = Number.isFinite(Number(rawTenantId))
    ? Number(rawTenantId)
    : String(rawTenantId)

  const allowed = await canManagePortal(payload, user, tenantId)
  if (!allowed) {
    return Response.json({ ok: false, error: 'Portal owner standing required.' }, { status: 403 })
  }

  const title = String(body.title || 'Nimue Alert Test').trim().slice(0, 120)
  const message = String(body.message || 'Instant Gotify-free alerts are online!').trim().slice(0, 400)
  const priority = ['normal', 'high', 'critical'].includes(String(body.priority))
    ? String(body.priority)
    : 'high'
  const deepLink = typeof body.deepLink === 'string' && body.deepLink.startsWith('/') ? body.deepLink : '/'

  const created = await payload.create({
    collection: 'application-logs' as any,
    data: {
      level: priority === 'critical' ? 'error' : priority === 'high' ? 'warning' : 'info',
      source: 'owner-alert',
      message,
      details: JSON.stringify({
        title,
        priority,
        deepLink,
        triggeredBy: (user as { email?: string }).email || user.id,
      }),
      tenant: Number(tenantId),
    } as never,
    overrideAccess: true,
  })

  return Response.json({ ok: true, id: String(created.id), title, message, priority })
}
