/**
 * earnReadiness — single source of truth for "can this endeavor take a real dollar yet?"
 * Uses the provider-agnostic Square + PayPal dual-rail state.
 */
import type { Payload, Where } from 'payload'
import {
  getConnectedSquareCredentials,
  getPlatformPayPalEnv,
  getPlatformSquareEnv,
  isPayPalConfigured,
  isSquareConfigured,
} from '@/lib/payments/config'
import { getMembershipPlans } from '@/utilities/membershipPlans'
import { getBillingMode } from '@/utilities/billingMode'

export interface EarnReadiness {
  ok: boolean
  error?: string
  tenantSlug?: string
  tenantName?: string
  ready: boolean
  billingMode: string
  checks: {
    connectRequired: boolean
    connectOnboarded: boolean
    chargesEnabled: boolean
    planCount: number
    planIds: Array<string | number>
    webhookConfigured: boolean
    providersConfigured: boolean
  }
  nextAction: string
}

export async function getEarnReadiness(
  payload: Payload,
  ref: { tenantId?: number | string; slug?: string },
): Promise<EarnReadiness> {
  const empty: EarnReadiness['checks'] = {
    connectRequired: false,
    connectOnboarded: false,
    chargesEnabled: false,
    planCount: 0,
    planIds: [],
    webhookConfigured: false,
    providersConfigured: false,
  }

  const where: Where =
    ref.tenantId != null ? { id: { equals: ref.tenantId } } : { slug: { equals: ref.slug || '' } }

  const tenants = await payload.find({
    collection: 'tenants',
    where,
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const tenant = tenants.docs?.[0] as any
  if (!tenant) {
    return {
      ok: false,
      error: 'tenant not found',
      ready: false,
      billingMode: 'unknown',
      checks: empty,
      nextAction: 'Endeavor not found.',
    }
  }

  const tenantSlug = tenant.slug as string
  const tenantName = (tenant.name as string) || tenantSlug

  const billingMode = await getBillingMode(payload, tenant.id)
  const sqCreds = await getConnectedSquareCredentials(payload, tenant.id).catch(() => null)
  const connectOnboarded = Boolean(sqCreds?.merchantId)
  const chargesEnabled = Boolean(
    sqCreds?.merchantId &&
    sqCreds?.locationId &&
    sqCreds.environment === 'production' &&
    (!sqCreds.expiresAt || Date.parse(sqCreds.expiresAt) > Date.now()),
  )
  const needsConnect = billingMode === 'connect'
  const connectReady = !needsConnect || (connectOnboarded && chargesEnabled)

  const plans = await getMembershipPlans(payload, tenant.id)
  const activePlans = plans.filter((p) => p.active !== false)

  const square = getPlatformSquareEnv()
  const paypal = getPlatformPayPalEnv()
  const squareReady = needsConnect
    ? chargesEnabled
    : Boolean(isSquareConfigured() && square.locationId && square.environment === 'production')
  const paypalReady = !needsConnect && isPayPalConfigured() && paypal.environment === 'production'
  const providersConfigured = squareReady || paypalReady
  const webhookConfigured = Boolean(
    (squareReady && square.webhookSignatureKey) || (paypalReady && paypal.webhookId),
  )

  let nextAction: string
  if (needsConnect && !connectReady) {
    nextAction =
      'Connect a production Square payout account with a location and valid credentials in Payments.'
  } else if (!providersConfigured) {
    nextAction = 'Check the production payment credentials and location before accepting payments.'
  } else if (!activePlans.length) {
    nextAction = 'Configure an active membership tier.'
  } else if (!webhookConfigured) {
    nextAction =
      'Configure the matching payment webhook to receive renewal and cancellation events.'
  } else {
    nextAction = 'Verify a complete payment and settlement before opening sales.'
  }
  const ready = providersConfigured && connectReady && activePlans.length > 0 && webhookConfigured

  return {
    ok: true,
    tenantSlug,
    tenantName,
    ready,
    billingMode,
    checks: {
      connectRequired: needsConnect,
      connectOnboarded,
      chargesEnabled,
      planCount: activePlans.length,
      planIds: activePlans.map((p) => p.id),
      webhookConfigured,
      providersConfigured,
    },
    nextAction,
  }
}
