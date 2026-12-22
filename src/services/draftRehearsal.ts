import { priceCheck, type Policy } from '../components/merchantPlan'
import type { DeliveryCard } from './merchantMath'
import { createHash } from 'node:crypto'

export function draftBasket(id: number, q: DeliveryCard, policy: Policy | null) {
  if (!Number.isSafeInteger(id) || id <= 0 || q.issue || !q.price || !q.cost || !q.usRates.length)
    return null
  const shipping = Math.max(...q.usRates)
  const terms = policy ?? { target: 500, rate: 300, fixed: 30, reserve: 100 }
  const current = priceCheck(terms, q.cost, shipping, q.price)
  if (!current) return null
  // Round up to a .95 point without ever cutting an existing draft price.
  const amount = Math.ceil((Math.max(current.floor, q.price) - 95) / 100) * 100 + 95
  const quote = priceCheck(terms, q.cost, shipping, amount)
  if (!quote?.meets || quote.left <= 0 || amount < 100 || amount > 50000) return null
  return {
    id,
    title: q.title,
    amount,
    cost: q.cost,
    shipping,
    current: q.price,
    floor: quote.floor,
    left: quote.left,
    terms,
    example: !policy,
  }
}
export function basketKey(
  site: number,
  basket: NonNullable<ReturnType<typeof draftBasket>>,
  day = new Date().toISOString().slice(0, 10),
) {
  return (
    'g35-' +
    createHash('sha256')
      .update(JSON.stringify([site, day, basket]))
      .digest('hex')
      .slice(0, 26)
  )
}
