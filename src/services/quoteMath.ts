export const inputs = {
  sale: 'Selling price',
  fee: 'Processing %',
  fixed: 'Fixed fee',
  reserve: 'Expected return loss per order',
  profit: 'Target profit per order',
  budget: 'Campaign cap',
  spent: 'Spent',
  clicks: 'Clicks',
  orders: 'Attributed orders',
}
export type Fields = Record<keyof typeof inputs, string>
export function money(s: string) {
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null
  return Math.round(Number(s) * 100)
}
export function estimate(data: Fields, cost: string, shipping: string) {
  const values = [
    data.sale,
    data.fee,
    data.fixed,
    data.reserve,
    data.profit,
    data.budget,
    data.spent,
    cost,
    shipping,
  ].map(money)
  if (
    values.some((v) => v === null) ||
    ![data.clicks, data.orders].every((v) => /^\d{1,7}$/.test(v))
  )
    return null
  const [sale, fee, fixed, reserve, profit, cap, spent, base, freight] = values as number[]
  if (!sale || fee > 10000) return null
  const before = sale - base - freight - fixed - Math.round((sale * fee) / 10000) - reserve
  const limit = before - profit
  const result = before * Number(data.orders) - spent
  const cac = Number(data.orders) ? Math.round(spent / Number(data.orders)) : null
  return {
    before,
    limit,
    result,
    cac,
    remaining: Math.max(0, cap - spent),
    hold: spent >= cap || limit <= 0 || spent > limit * Number(data.orders),
    rate: Number(data.clicks) ? (Number(data.orders) / Number(data.clicks)) * 100 : null,
  }
}
