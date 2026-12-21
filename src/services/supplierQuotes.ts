import type { PODSyncProduct } from '@/lib/fulfillment/types'
export type Saved = {
  title: string
  cents: string | number | null
  pod: {
    account?: string
    externalProductId?: string
    variants?: { externalVariantId?: string; sku?: string }[]
  }
}
export type Quote = {
  title: string
  price: number | null
  cost: number | null
  available: number | null
  issue: string | null
}
const positive = (n: number) => (Number.isSafeInteger(n) && n > 0 ? n : null)
export function compareDraft(row: Saved, shop: string, items: PODSyncProduct[]): Quote {
  const price = positive(Number(row.cents))
  const hold = (issue: string): Quote => ({
    title: row.title,
    price,
    cost: null,
    available: null,
    issue,
  })
  const pod = row.pod
  if (!shop || String(pod?.account) !== shop) return hold('Different or missing shop')
  const item = items.find(
    (p) => p.provider === 'printify' && p.externalProductId === pod.externalProductId,
  )
  if (!item) return hold('Product absent from this catalog page')
  const saved = pod.variants?.length === 1 ? pod.variants[0] : null
  const variant = item.variants.find((v) => v.externalVariantId === saved?.externalVariantId)
  if (
    !variant ||
    !saved?.externalVariantId ||
    saved.externalVariantId === '0' ||
    (saved.sku && saved.sku !== variant.sku)
  )
    return hold('Check variant or SKU')
  if (variant.inStock !== true) return hold('Availability unconfirmed')
  if (!price || variant.currency !== 'USD' || variant.retailPriceCents !== price)
    return hold('Review price or currency')
  const cost = positive(Number(variant.costCents))
  if (!cost) return hold('Unit cost missing')
  return { title: row.title, price, cost, available: price - cost, issue: null }
}
// All amounts in cents. Fee rate in basis points. Round to the nearest cent at each candidate price.
export function requiredPrice(costs: number, bps: number) {
  if (
    !Number.isSafeInteger(costs) ||
    costs < 0 ||
    !Number.isInteger(bps) ||
    bps < 0 ||
    bps >= 10000
  )
    return null
  let lo = 1,
    hi = 999999999
  const covers = (price: number) => price - Math.round((price * bps) / 10000) >= costs
  if (!covers(hi)) return null
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (covers(mid)) hi = mid
    else lo = mid + 1
  }
  return lo
}
