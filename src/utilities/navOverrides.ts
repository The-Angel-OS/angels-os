import {discoverySetting,type DiscoverySetting} from './discovery'
/**
 * Nav overrides — the small editable layer on top of a fully DERIVED menu.
 *
 * The menu configures itself from what the endeavor actually has: Shop appears
 * when there are published products, Posts when there are posts, Book when a
 * service is enabled, Join when a membership plan exists, Discovery from the
 * Endeavor's network-visible flag. Adding a product IS the toggle. A settings
 * screen mirroring those signals would be a second source of truth for the same
 * fact, and the menu would then be wrong in two places instead of one.
 *
 * So this holds only what derivation genuinely cannot know — an owner's
 * intent:
 *   • hidden  — "I have this, but don't advertise it"
 *   • pinned  — "keep this up front regardless of the inline cap"
 *   • maxInline — how many items ride the top bar before the rest collapse
 *
 * Stored in the schema-free `settings` bag (same mechanism as membership plans),
 * so there is no migration and LEO can edit it with the tools it already has.
 */
import type { Payload } from 'payload'
import { getJsonSetting, setJsonSetting } from '@/services/SettingService'

export interface NavOverrides {
  discovery?: DiscoverySetting
  /** URLs never shown, e.g. ['/shop'] on a portal that sells but doesn't advertise it. */
  shortcuts?: string[]
  hidden: string[]
  /** URLs kept in the primary bar regardless of the inline cap. */
  pinned: string[]
  /** URLs explicitly demoted into the "More ▾" dropdown (overrides auto-promotion). */
  demoted?: string[]
  /** Explicit top-bar ordering by URL, e.g. ['/', '/posts', '/shop', '/events', '/book']. */
  order?: string[]
  /** Items inline before the rest collapse into "More". 0 = pinned only. */
  maxInline?: number
  /** Drop the "More" overflow entirely — a single-product storefront has no
   *  Events to advertise, Book is empty, and Dashboard already lives in the
   *  user menu, so "More" opens onto things the visitor doesn't need. Desktop
   *  only: the mobile drawer still lists everything. */
  hideMore?: boolean
}

const ENTITY = 'nav-overrides'
const ENTITY_ID = 'nav'
const SETTING = 'overrides'

export const EMPTY_NAV_OVERRIDES: NavOverrides = { hidden: [], pinned: [] }

/** Normalize whatever is in the bag — hand-edited settings shouldn't crash a nav. */
export function normalizeNavOverrides(raw: unknown): NavOverrides {
  const o = (raw ?? {}) as Partial<NavOverrides>
  const list = (v: unknown): string[] =>
    Array.isArray(v)
      ? Array.from(new Set(v.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)))
      : []
  const discovery=discoverySetting(o.discovery)
  const max = Number(o.maxInline)
  const pinned = list(o.pinned)
  const demoted = list(o.demoted)
  const order = list(o.order)
  return {
    ...(Array.isArray(o.shortcuts)?{shortcuts:list(o.shortcuts).filter(k=>/^(posts|events|products):[1-9]\d{0,9}$/.test(k)).slice(0,12)}:{}),
    ...(discovery?{discovery}:{}),
    hidden: list(o.hidden),
    pinned,
    ...(demoted.length > 0 ? { demoted } : {}),
    ...(order.length > 0 ? { order } : {}),
    // ZERO IS MEANINGFUL, BUT ONLY ALONGSIDE PINS. Pinned items bypass the cap,
    // so `maxInline: 0` is the only way to say "the bar holds exactly what I
    // pinned and nothing the platform derives" — without it, a positive cap is
    // just a slot Discovery takes on its way past. With NOTHING pinned the same
    // zero renders an empty bar, which is why it was originally dropped, so the
    // pins are the condition rather than the value being rejected outright.
    ...(Number.isFinite(max) && (max > 0 || (max === 0 && pinned.length > 0))
      ? { maxInline: Math.floor(max) }
      : {}),
    ...(o.hideMore ? { hideMore: true } : {}),
  }
}

export { applyNavOrder } from './navPartition'

export async function getNavOverrides(
  payload: Payload,
  tenantId: number | string,
): Promise<NavOverrides> {
  const raw = await getJsonSetting<NavOverrides>(
    payload,
    { entityName: ENTITY, entityId: ENTITY_ID, tenantId },
    SETTING,
  )
  return normalizeNavOverrides(raw)
}

export async function setNavOverrides(
  payload: Payload,
  tenantId: number | string,
  next: Partial<NavOverrides>,
  opts?: { replace?: boolean },
): Promise<NavOverrides> {
  const base = opts?.replace ? EMPTY_NAV_OVERRIDES : await getNavOverrides(payload, tenantId)
  const merged = normalizeNavOverrides({ ...base, ...next })
  await setJsonSetting(payload, { entityName: ENTITY, entityId: ENTITY_ID, tenantId }, SETTING, merged)
  return merged
}

/**
 * Apply overrides to a derived nav. Hidden wins over pinned — an owner who says
 * "don't show this" means it, even if it was pinned earlier and forgotten.
 */
export function applyNavOverrides<T extends { link?: { url?: string | null } | null }>(
  items: T[],
  overrides: NavOverrides,
): { items: T[]; pinned: string[]; maxInline?: number; hideMore?: boolean } {
  const hidden = new Set(overrides.hidden)
  const kept = items.filter((i) => !hidden.has(i?.link?.url ?? ''))
  return {
    items: kept,
    pinned: overrides.pinned.filter((u) => !hidden.has(u)),
    ...(overrides.maxInline ? { maxInline: overrides.maxInline } : {}),
    ...(overrides.hideMore ? { hideMore: true } : {}),
  }
}
