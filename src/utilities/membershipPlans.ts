/**
 * membershipPlans — recurring plan definitions, in the schema-drift-proof settings
 * bag (no new column/table). A tenant's plans are a JSON array under entity
 * 'membership-plans'. The Memberships collection records actual subscriptions; this
 * is just the menu of what you can subscribe TO.
 *
 * @see src/collections/Memberships  @see src/services/SettingService
 */
import type { Payload } from 'payload'
import { getJsonSetting, setJsonSetting } from '@/services/SettingService'

export interface MembershipPlan {
  /** Stable id (slug-ish), referenced by Memberships.planId. */
  id: string
  name: string
  amountCents: number
  interval: 'month' | 'year'
  description?: string
  /** Hidden plans aren't offered on the public join surface but still bill. */
  active?: boolean
}

const ENTITY = 'membership-plans'
const ENTITY_ID = 'plans'
const SETTING = 'plans'

export function starterPlans(): MembershipPlan[] {
  return [
    { id: 'free', name: 'Free', amountCents: 0, interval: 'month', active: false },
    { id: 'founding-dollar', name: 'Founding Dollar', amountCents: 100, interval: 'month', active: false },
    { id: 'crew', name: 'Crew', amountCents: 1000, interval: 'month', active: false },
    { id: 'navigator', name: 'Navigator', amountCents: 2500, interval: 'month', active: false },
    { id: 'pilgrim-annual', name: 'Pilgrim Annual', amountCents: 10000, interval: 'year', active: false },
  ]
}

export async function getMembershipPlans(
  payload: Payload,
  tenantId: number | string,
): Promise<MembershipPlan[]> {
  const arr = await getJsonSetting<MembershipPlan[]>(
    payload,
    { entityName: ENTITY, entityId: ENTITY_ID, tenantId },
    SETTING,
  )
  return arr === undefined ? starterPlans() : Array.isArray(arr) ? arr : []
}

export async function getMembershipPlan(
  payload: Payload,
  tenantId: number | string,
  planId: string,
): Promise<MembershipPlan | undefined> {
  const plans = await getMembershipPlans(payload, tenantId)
  return plans.find((p) => p.id === planId)
}

/** Upsert a single plan (by id). Returns the full list after the change. */
export async function upsertMembershipPlan(
  payload: Payload,
  tenantId: number | string,
  plan: MembershipPlan,
): Promise<MembershipPlan[]> {
  const plans = await getMembershipPlans(payload, tenantId)
  const idx = plans.findIndex((p) => p.id === plan.id)
  if (idx >= 0) plans[idx] = { ...plans[idx], ...plan }
  else plans.push({ active: true, ...plan })
  await setJsonSetting(payload, { entityName: ENTITY, entityId: ENTITY_ID, tenantId }, SETTING, plans)
  return plans
}

export async function removeMembershipPlan(
  payload: Payload,
  tenantId: number | string,
  planId: string,
): Promise<MembershipPlan[]> {
  const plans = (await getMembershipPlans(payload, tenantId)).filter((p) => p.id !== planId)
  await setJsonSetting(payload, { entityName: ENTITY, entityId: ENTITY_ID, tenantId }, SETTING, plans)
  return plans
}
