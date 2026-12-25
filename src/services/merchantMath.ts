import type { Quote } from './supplierQuotes'
export type VariantReview = {label:string; stock:boolean; retail:number|null; cost:number|null; shipping:number[]}
export type DeliveryCard = Quote & { usRates: number[]; matrix?:VariantReview[] }
export function marginRange(row:VariantReview, price:number){
  if(!Number.isSafeInteger(price)||price<=0||!row.stock||row.cost===null||row.cost<=0||!row.shipping.length)return null
  return [price-row.cost-Math.max(...row.shipping),price-row.cost-Math.min(...row.shipping)]
}
export function usRates(data: unknown, id: string): number[] {
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) return []
  const profiles = (data as { profiles?: unknown[] } | null)?.profiles
  if (!Array.isArray(profiles)) return []
  const values = new Set<number>()
  for (const profile of profiles) {
    const p = profile as {
      countries?: string[]
      variant_ids?: number[]
      first_item?: { currency?: string; cost?: number }
    }
    if (
      !Array.isArray(p?.countries) ||
      !p.countries.includes('US') ||
      !Array.isArray(p.variant_ids) ||
      !p.variant_ids.includes(Number(id))
    )
      continue
    const cost = p.first_item?.cost
    if (
      p.first_item?.currency === 'USD' &&
      typeof cost === 'number' &&
      Number.isSafeInteger(cost) &&
      cost >= 0
    )
      values.add(cost)
  }
  return [...values].sort((a, b) => a - b)
}
export function compareDelivery(q: DeliveryCard) {
  if (q.issue || q.price === null || q.cost === null) return []
  const price = q.price,
    cost = q.cost
  return q.usRates.map((shipping) => ({
    shipping,
    delivered: cost + shipping,
    remainder: price - cost - shipping,
  }))
}
export function readiness(cards: DeliveryCard[]) {
  const seen = cards.filter((c) => compareDelivery(c).length > 0)
  const losses = seen.filter((c) => compareDelivery(c).every((v) => v.remainder <= 0)).length
  return { checked: seen.length, unresolved: cards.length - seen.length, losses }
}
export { pricingPrompt as asksForCosts } from '../components/primerCard'

export function deliveryPreview(quotes: DeliveryCard[]) {
  return {
    kind: 'delivery-price',
    version: 1,
    items: quotes.flatMap((q) =>
      q.issue || q.cost === null || q.price === null || !q.usRates.length
        ? []
        : [{ title: q.title.slice(0, 120), price: q.price, cost: q.cost, rates: q.usRates }],
    ),
  }
}

export function deliveryRange(card: DeliveryCard) {
  const rates = compareDelivery(card)
  if (!rates.length || !card.price) return null
  const values = rates.map((r) => r.remainder)
  return {
    low: Math.min(...values),
    high: Math.max(...values),
    floor: Math.max(...rates.map((r) => r.delivered)),
    bestPercent: Math.round((1000 * Math.max(...values)) / card.price) / 10,
  }
}
