// Identical v1 contract in Core and Nimue. No executable payloads or remote actions.
export type Item = { title: string; price: number; cost: number; rates: number[] }
export type PriceCard = { kind: 'delivery-price'; version: 1; items: Item[] }
const cents = (v: unknown) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= 99999999
export function decodeCard(input: unknown): PriceCard {
  const c = input as PriceCard
  if (
    c?.kind !== 'delivery-price' ||
    c.version !== 1 ||
    !Array.isArray(c.items) ||
    c.items.length > 20
  )
    throw Error('Unsupported card')
  const items = c.items.map((i) => {
    if (
      typeof i?.title !== 'string' ||
      !i.title.trim() ||
      i.title.length > 120 ||
      !cents(i.price) ||
      !cents(i.cost) ||
      !Array.isArray(i.rates) ||
      !i.rates.length ||
      i.rates.length > 100 ||
      !i.rates.every(cents)
    )
      throw Error('Invalid quote')
    return {
      title: i.title,
      price: i.price,
      cost: i.cost,
      rates: [...new Set(i.rates)].sort((a, b) => a - b),
    }
  })
  return { kind: 'delivery-price', version: 1, items }
}
export function preview(item: Item, shipping: number, price: string) {
  if (!item.rates.includes(shipping) || !/^\d{1,6}([.,]\d{1,2})?$/.test(price.trim())) return null
  const [whole, part = ''] = price.trim().replace(',', '.').split('.')
  const amount = Number(whole) * 100 + Number(part.padEnd(2, '0'))
  const delivered = item.cost + shipping
  return { delivered, remainder: amount - delivered }
}
export function pricingPrompt(text: string) {
  return (
    /\b(printify|supplier|merchant|shirts?|drafts?)\b/i.test(text) &&
    /\b(costs?|profit\w*|margins?|shipping|freight|delivery|pricing|compare|break[- ]?even)\b/i.test(
      text,
    )
  )
}
