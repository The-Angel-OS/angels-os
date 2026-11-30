/**
 * Nav partitioning — decide which items stay inline (primary) and which collapse
 * into the "More ▾" dropdown.
 *
 * Rules layered on top of a simple inline cap:
 *  - `forceOverflowUrls`: ALWAYS in More regardless of room (e.g. /dashboard).
 *  - `demoteUrls`: in More because the section is empty (e.g. /shop with no
 *    products, /events with none) — they become first-class again automatically
 *    once populated, since the caller recomputes demoteUrls from live counts.
 *  - everything else fills primary up to `maxInline`, the rest overflow.
 *
 * Original order is preserved within each band. Pure + testable.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NavItem = any

const urlOf = (i: NavItem): string | undefined => i?.link?.url ?? undefined

export interface PartitionOpts {
  maxInline: number
  /** ALWAYS primary, regardless of cap or demotion (e.g. /federation/discover). */
  forcePrimaryUrls?: string[]
  forceOverflowUrls?: string[]
  demoteUrls?: string[]
}

export function partitionNavItems(
  menu: NavItem[],
  opts: PartitionOpts,
): { primary: NavItem[]; overflow: NavItem[] } {
  const forcePrimary = new Set(opts.forcePrimaryUrls ?? [])
  const demote = new Set([...(opts.forceOverflowUrls ?? []), ...(opts.demoteUrls ?? [])])
  const primary: NavItem[] = []
  const overflow: NavItem[] = []

  for (const item of Array.isArray(menu) ? menu : []) {
    const u = urlOf(item) as string
    if (forcePrimary.has(u)) {
      primary.push(item) // pinned top-level — wins over cap and demotion
    } else if (demote.has(u)) {
      overflow.push(item)
    } else if (primary.length < opts.maxInline) {
      primary.push(item)
    } else {
      overflow.push(item)
    }
  }
  return { primary, overflow }
}

/**
 * Reorder a derived menu using the owner's explicit URL order.
 * Items whose URL appears in `order` are sorted by their rank in `order`;
 * Home (`/`) stays anchored at index 0 unless explicitly included in `order`,
 * and any remaining items preserve their original relative order after ordered items.
 * Pure + client-safe.
 */
export function applyNavOrder<T extends { link?: { url?: string | null } | null }>(
  items: T[],
  order?: string[],
): T[] {
  if (!Array.isArray(order) || order.length === 0) return items
  const rank = new Map<string, number>()
  order.forEach((url, idx) => {
    if (!rank.has(url)) rank.set(url, idx)
  })
  const hasExplicitHome = rank.has('/')
  return items
    .map((item, origIdx) => {
      const url = item?.link?.url ?? ''
      const isAnchoredHome = !hasExplicitHome && url === '/'
      const explicitRank = rank.get(url)
      return { item, origIdx, isAnchoredHome, explicitRank }
    })
    .sort((a, b) => {
      if (a.isAnchoredHome !== b.isAnchoredHome) return a.isAnchoredHome ? -1 : 1
      const aHas = a.explicitRank !== undefined
      const bHas = b.explicitRank !== undefined
      if (aHas && bHas) return (a.explicitRank as number) - (b.explicitRank as number)
      if (aHas !== bHas) return aHas ? -1 : 1
      return a.origIdx - b.origIdx
    })
    .map((entry) => entry.item)
}
