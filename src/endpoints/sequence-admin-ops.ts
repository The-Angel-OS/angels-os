/**
 * Drip Sequences Admin Console API — /api/sequence-ops/*
 *
 *   - GET  /api/sequence-ops/status    (sequences + enrollment breakdown + today's 40/day pacing)
 *   - POST /api/sequence-ops/toggle    (pause / resume a sequence safely)
 *   - POST /api/sequence-ops/test-send (send Step 0 preview to the logged-in admin's email)
 *   - POST /api/sequence-ops/run-now   (trigger one paced tick for this tenant right now)
 *
 * Strictly gated to tenant_admin / tenant_manager / super_admin. Zero DB migrations.
 */
import type { PayloadHandler } from 'payload'
import { ADMIN_ROLES, checkRole } from '@/access/utilities'
import { getJsonSetting } from '@/services/SettingService'
import { resolveEmailSender } from '@/utilities/resolveEmailSender'
import { getServerSideURL } from '@/utilities/getURL'
import { sequenceTickHandler } from '@/endpoints/sequence-tick'
import { emitSchedulerReport } from '@/jobs/cronTasks'

const MANAGER_ROLES = new Set(['tenant_admin', 'tenant_manager'])

async function requireSequenceManager(
  req: Parameters<PayloadHandler>[0],
  requestedTenantId?: number | string | null,
): Promise<{ ok: true; tenantId: number } | { ok: false; res: Response }> {
  const { payload, user } = req
  if (!user) {
    return { ok: false, res: Response.json({ error: 'Authentication required' }, { status: 401 }) }
  }

  let tenantId = requestedTenantId ? Number(requestedTenantId) : 0
  if (!tenantId) {
    try {
      const { resolveTenantFromHeaders } = await import('@/utilities/resolveTenantFromHeaders')
      const resolved = await resolveTenantFromHeaders()
      if (resolved?.tenantId) tenantId = Number(resolved.tenantId)
    } catch {
      /* fallback */
    }
  }
  if (!tenantId) tenantId = 1

  if (checkRole(ADMIN_ROLES, user)) {
    return { ok: true, tenantId }
  }

  const memberships = await payload.find({
    collection: 'tenant-memberships',
    where: {
      and: [
        { user: { equals: user.id } },
        { tenant: { equals: tenantId } },
        { status: { equals: 'active' } },
      ],
    },
    limit: 5,
    depth: 0,
    overrideAccess: true,
  })
  const allowed = memberships.docs.some((m) =>
    MANAGER_ROLES.has(String((m as { role?: string }).role)),
  )
  if (!allowed) {
    return { ok: false, res: Response.json({ error: 'Not permitted for this portal' }, { status: 403 }) }
  }
  return { ok: true, tenantId }
}

export const sequenceStatusHandler: PayloadHandler = async (req) => {
  const url = new URL(req.url || '', 'http://localhost')
  const gate = await requireSequenceManager(req, url.searchParams.get('tenantId'))
  if (!gate.ok) return gate.res

  const { payload } = req
  const { tenantId } = gate
  const dailyCap = Math.max(1, Number(process.env.SEQUENCE_DAILY_CAP || 40) || 40)
  const today = new Date().toISOString().slice(0, 10)
  const dayKey = `day-${today}`

  const pacingRec = await getJsonSetting<{ count: number; updatedAt?: string }>(
    payload,
    { entityName: 'SequencePacing', entityId: 'daily', tenantId },
    dayKey,
  ).catch(() => null)
  const sentToday = Number(pacingRec?.count || 0)

  const seqRes = await payload.find({
    collection: 'sequences',
    where: { tenant: { equals: tenantId } },
    limit: 50,
    depth: 0,
    sort: '-updatedAt',
    overrideAccess: true,
  })

  const sequences = []
  for (const raw of seqRes.docs as unknown as Array<Record<string, unknown>>) {
    const seqId = raw.id as number | string
    const [activeRes, completedRes, stoppedRes, recentRes] = await Promise.all([
      payload.count({
        collection: 'sequence-enrollments',
        where: { and: [{ sequence: { equals: seqId } }, { status: { equals: 'active' } }] },
        overrideAccess: true,
      }),
      payload.count({
        collection: 'sequence-enrollments',
        where: { and: [{ sequence: { equals: seqId } }, { status: { equals: 'completed' } }] },
        overrideAccess: true,
      }),
      payload.count({
        collection: 'sequence-enrollments',
        where: { and: [{ sequence: { equals: seqId } }, { status: { equals: 'stopped' } }] },
        overrideAccess: true,
      }),
      payload.find({
        collection: 'sequence-enrollments',
        where: { sequence: { equals: seqId } },
        limit: 25,
        depth: 1,
        sort: '-lastSentAt',
        overrideAccess: true,
      }),
    ])

    const recent = (recentRes.docs as unknown as Array<Record<string, unknown>>).map((e) => {
      const c = typeof e.contact === 'object' && e.contact ? (e.contact as Record<string, unknown>) : {}
      return {
        id: e.id,
        name: String(c.name || ''),
        email: String(c.email || ''),
        status: String(e.status || 'active'),
        stoppedReason: e.stoppedReason ? String(e.stoppedReason) : null,
        currentStep: Number(e.currentStep || 0),
        lastSentAt: e.lastSentAt ? String(e.lastSentAt) : null,
        nextSendAt: e.nextSendAt ? String(e.nextSendAt) : null,
      }
    })

    sequences.push({
      id: seqId,
      name: String(raw.name || ''),
      trigger: String(raw.trigger || 'manual'),
      isActive: Boolean(raw.isActive),
      stopOnPurchase: Boolean(raw.stopOnPurchase),
      steps: Array.isArray(raw.steps) ? raw.steps : [],
      counts: {
        active: activeRes.totalDocs,
        completed: completedRes.totalDocs,
        stopped: stoppedRes.totalDocs,
        total: activeRes.totalDocs + completedRes.totalDocs + stoppedRes.totalDocs,
      },
      recent,
    })
  }

  const betaJoinedRes = await payload
    .count({
      collection: 'contacts',
      where: {
        and: [
          { tenant: { equals: tenantId } },
          { source: { equals: 'clerk-lms' } },
          { contactStatus: { equals: 'accepted' } },
        ],
      },
      overrideAccess: true,
    })
    .catch(() => ({ totalDocs: 0 }))

  return Response.json({
    ok: true,
    tenantId,
    today,
    sentToday,
    dailyCap,
    remainingToday: Math.max(0, dailyCap - sentToday),
    betaJoinedCount: betaJoinedRes.totalDocs,
    betaGoal: 12,
    sequences,
  })
}

export const sequenceToggleHandler: PayloadHandler = async (req) => {
  let body: Record<string, unknown> = {}
  try {
    body = (await (req as Request).json()) as Record<string, unknown>
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const gate = await requireSequenceManager(req, body.tenantId as number | string | undefined)
  if (!gate.ok) return gate.res

  const sequenceId = body.sequenceId as number | string | undefined
  if (!sequenceId) {
    return Response.json({ error: 'sequenceId is required' }, { status: 400 })
  }

  const isActive = Boolean(body.isActive)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (req.payload.update as any)({
    collection: 'sequences',
    id: sequenceId,
    data: { isActive },
    overrideAccess: true,
  })

  return Response.json({ ok: true, sequenceId, isActive })
}

export const sequenceTestSendHandler: PayloadHandler = async (req) => {
  let body: Record<string, unknown> = {}
  try {
    body = (await (req as Request).json()) as Record<string, unknown>
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const gate = await requireSequenceManager(req, body.tenantId as number | string | undefined)
  if (!gate.ok) return gate.res

  const sequenceId = body.sequenceId as number | string | undefined
  const stepIndex = Math.max(0, Number(body.stepIndex || 0))
  const toEmail =
    (typeof body.to === 'string' && body.to.trim()) ||
    ((req.user as { email?: string } | null)?.email || '').trim()

  if (!sequenceId || !toEmail) {
    return Response.json({ error: 'sequenceId and recipient email are required' }, { status: 400 })
  }

  const seq = (await req.payload
    .findByID({ collection: 'sequences', id: sequenceId, depth: 0, overrideAccess: true })
    .catch(() => null)) as {
    name?: string
    steps?: Array<{ subject: string; body: string }>
  } | null

  const step = seq?.steps?.[stepIndex]
  if (!step) {
    return Response.json({ error: 'Sequence step not found' }, { status: 404 })
  }

  const sender = await resolveEmailSender(req.payload, gate.tenantId)
  const unsubscribeUrl = `${getServerSideURL()}/unsubscribe/test-preview`
  const vars: Record<string, string> = {
    name: (req.user as { name?: string } | null)?.name || 'Kenneth',
    email: toEmail,
    unsubscribeUrl,
  }
  const personalize = (tpl: string) =>
    tpl.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => vars[k] ?? '')

  const html = `${personalize(step.body)}
    <hr style="border:none;border-top:1px solid #eee;margin:32px 0;" />
    <p style="font-size:12px;color:#999;text-align:center;">
      [TEST PREVIEW] · <a href="${unsubscribeUrl}" style="color:#999;">Unsubscribe</a>
    </p>`

  await sender.sendEmail({
    to: toEmail,
    subject: `[TEST] ${personalize(step.subject)}`,
    html,
    text: `${personalize(step.body).replace(/<[^>]+>/g, '')}\n\nUnsubscribe: ${unsubscribeUrl}`,
  })

  return Response.json({ ok: true, sentTo: toEmail, stepIndex })
}

export const sequenceRunNowHandler: PayloadHandler = async (req) => {
  const gate = await requireSequenceManager(req)
  if (!gate.ok) return gate.res

  const startedAt = Date.now()
  const secret = process.env.CRON_SECRET || ''
  const headers = new Headers(req.headers)
  if (secret) headers.set('authorization', `Bearer ${secret}`)

  // Delegate straight into sequenceTickHandler with authorized headers
  // (Never Object.assign onto Request.prototype — `headers` is a read-only getter in Node 22!)
  const proxyReq = {
    payload: req.payload,
    user: req.user,
    url: req.url || 'http://localhost/api/sequence-ops/tick',
    method: 'POST',
    headers,
    json: async () => ({}),
  } as unknown as Parameters<PayloadHandler>[0]
  const res = await sequenceTickHandler(proxyReq)
  const durationMs = Date.now() - startedAt

  // Report completion to the active portal's AI Bus #scheduler channel so LEO has full telemetry
  try {
    const cloned = res.clone()
    const payloadJson = (await cloned.json().catch(() => ({}))) as Record<string, unknown>
    const summary = `sent=${payloadJson.sent ?? 0}, skippedPaused=${payloadJson.skippedPaused ?? 0}, dailyCapped=${payloadJson.capped ?? 0}, failed=${payloadJson.failed ?? 0}`
    await emitSchedulerReport(req, {
      tenantId: gate.tenantId,
      jobId: 'sequence-tick',
      jobName: 'Drip Sequences Tick',
      durationMs,
      summary,
      status: res.ok ? 'ok' : 'error',
      triggeredBy: (req.user as { email?: string } | null)?.email || 'manual',
      body: payloadJson,
    })
  } catch {
    /* non-fatal */
  }

  return res
}
