/**
 * Mobile In-App Purchase (Google Play Billing / Apple IAP via RevenueCat) Webhook
 * POST /api/payment-ops/iap-webhook
 *
 * Syncs mobile subscription purchases, renewals, and expirations from RevenueCat
 * (Google Play Billing & Apple App Store IAP) straight onto `Tenants.portalPlan`
 * with zero database schema migrations.
 *
 * Security:
 *   - Fails closed if `IAP_WEBHOOK_SECRET` is not set (HTTP 503).
 *   - Requires `Authorization: Bearer <IAP_WEBHOOK_SECRET>` verified with
 *     constant-time comparison.
 *   - Idempotent via `SettingService` (`entityName: 'IapLedger'`).
 *   - Never overwrites `portalPlan: 'demo'`.
 */
import crypto from 'node:crypto'
import type { PayloadHandler } from 'payload'
import { getJsonSetting, setJsonSetting } from '@/services/SettingService'
import { logError } from '@/utilities/logError'

type TargetPlan = 'creator' | 'site' | 'business'

function mapProductToPortalPlan(
  productId?: string | null,
  entitlementIds?: string[] | null,
): TargetPlan | null {
  const candidates = [
    ...(Array.isArray(entitlementIds) ? entitlementIds : []),
    productId || '',
  ]
    .map((s) => String(s || '').toLowerCase())
    .filter(Boolean)

  for (const c of candidates) {
    if (c.includes('studio') || c.includes('business')) return 'business'
    if (c.includes('pro') || c === 'site') return 'site'
    if (c.includes('creator')) return 'creator'
  }
  return null
}

function timingSafeBearerMatch(headerValue: string, expectedSecret: string): boolean {
  const expected = `Bearer ${expectedSecret}`
  const a = Uint8Array.from(Buffer.from(headerValue))
  const b = Uint8Array.from(Buffer.from(expected))
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

export const iapWebhookHandler: PayloadHandler = async (req) => {
  const { payload } = req
  const secret = (process.env.IAP_WEBHOOK_SECRET || '').trim()
  if (!secret) {
    return Response.json(
      { error: 'IAP webhook secret is not configured.' },
      { status: 503 },
    )
  }

  const authHeader = req.headers?.get?.('authorization') || ''
  if (!timingSafeBearerMatch(authHeader, secret)) {
    return Response.json({ error: 'Invalid IAP webhook authorization' }, { status: 401 })
  }

  let body: Record<string, unknown> = {}
  try {
    body = (await (req as Request).json()) as Record<string, unknown>
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const event = (body.event && typeof body.event === 'object'
    ? body.event
    : body) as Record<string, unknown>

  const eventId = String(event.id || '').trim()
  const eventType = String(event.type || '').trim().toUpperCase()
  const appUserId = String(event.app_user_id || '').trim()
  const productId = typeof event.product_id === 'string' ? event.product_id : null
  const entitlementIds = Array.isArray(event.entitlement_ids)
    ? event.entitlement_ids.map((x) => String(x))
    : null
  const store = typeof event.store === 'string' ? event.store : 'PLAY_STORE'

  if (!eventType) {
    return Response.json({ received: true, ignored: true, reason: 'missing_event_type' })
  }

  // Idempotency guard via SettingService (zero DB migrations)
  if (eventId) {
    const seen = await getJsonSetting<{ processedAt: string }>(
      payload,
      { entityName: 'IapLedger', entityId: 'events', tenantId: undefined },
      `evt-${eventId}`,
    ).catch(() => null)
    if (seen?.processedAt) {
      return Response.json({ received: true, duplicate: true, eventId })
    }
  }

  // Resolve target tenantId from RevenueCat subscriber_attributes or user's primary owned portal
  const attrs =
    event.subscriber_attributes && typeof event.subscriber_attributes === 'object'
      ? (event.subscriber_attributes as Record<string, { value?: string }>)
      : {}
  const attrTenantRaw = attrs.tenantId?.value || attrs.$tenantId?.value || ''
  let tenantId: number | null =
    attrTenantRaw && /^\d+$/.test(attrTenantRaw) ? Number(attrTenantRaw) : null

  if (tenantId == null && appUserId && /^\d+$/.test(appUserId)) {
    try {
      const memberships = await payload.find({
        collection: 'tenant-memberships',
        where: {
          and: [
            { user: { equals: Number(appUserId) } },
            { role: { equals: 'tenant_admin' } },
            { status: { equals: 'active' } },
          ],
        },
        sort: 'createdAt',
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
      const first = memberships.docs?.[0] as { tenant?: number | { id: number } } | undefined
      if (first?.tenant) {
        tenantId = typeof first.tenant === 'object' ? Number(first.tenant.id) : Number(first.tenant)
      }
    } catch {
      /* handled below */
    }
  }

  if (tenantId == null) {
    return Response.json({
      received: true,
      ignored: true,
      reason: 'no_target_tenant',
      appUserId,
    })
  }

  const mappedPlan = mapProductToPortalPlan(productId, entitlementIds)
  const activateTypes = new Set([
    'INITIAL_PURCHASE',
    'RENEWAL',
    'UNCANCELLATION',
    'PRODUCT_CHANGE',
    'NON_RENEWING_PURCHASE',
  ])

  let appliedPlan: string | null = null
  try {
    const tenant = (await payload
      .findByID({
        collection: 'tenants',
        id: tenantId,
        depth: 0,
        overrideAccess: true,
      })
      .catch(() => null)) as { portalPlan?: string | null } | null

    if (!tenant) {
      return Response.json({ received: true, ignored: true, reason: 'tenant_not_found' })
    }
    if (tenant.portalPlan === 'demo') {
      return Response.json({ received: true, ignored: true, reason: 'demo_portal_protected' })
    }

    if (activateTypes.has(eventType) && mappedPlan) {
      appliedPlan = mappedPlan
      if (tenant.portalPlan !== mappedPlan) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (payload.update as any)({
          collection: 'tenants',
          id: tenantId,
          data: { portalPlan: mappedPlan },
          overrideAccess: true,
        })
      }
    } else if (eventType === 'EXPIRATION') {
      appliedPlan = 'free'
      if (tenant.portalPlan !== 'free') {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await (payload.update as any)({
          collection: 'tenants',
          id: tenantId,
          data: { portalPlan: 'free' },
          overrideAccess: true,
        })
      }
    }

    if (eventId) {
      await setJsonSetting(
        payload,
        { entityName: 'IapLedger', entityId: 'events', tenantId: undefined },
        `evt-${eventId}`,
        {
          processedAt: new Date().toISOString(),
          eventType,
          store,
          appUserId,
          tenantId,
          productId,
          appliedPlan,
        },
      ).catch(() => {})
    }

    return Response.json({
      ok: true,
      received: true,
      eventType,
      tenantId,
      appliedPlan,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    void logError({
      source: 'payment-ops/iap-webhook',
      message: `IAP webhook failed (${eventType}, tenant ${tenantId}): ${msg}`,
      tenantId,
    })
    return Response.json({ error: msg }, { status: 500 })
  }
}
