import { createHash } from 'node:crypto'
import type { merchantCards } from './merchantReview'

export function previewQuote(
  data: Awaited<ReturnType<typeof merchantCards>>,
  design: string,
  size: string,
  actor: string,
  day: string,
) {
  const product = design === 'soul-van' ? 125 : design === 'escape-crew' ? 126 : 0
  if (!product || !data || !/^(XS|S|M|L|XL|[2-5]XL)$/.test(size)) return null
  const idx = data.productIds.findIndex((id) => Number(id) === product)
  const binding = data.draftBindings?.[idx]
  const quote = data.quotes[idx]
  if (
    !binding ||
    !quote ||
    quote.issue ||
    JSON.parse(binding)[1] !== '6b28819fcee3df1e7e02744' + (product === 125 ? 'f' : 'e')
  )
    return null
  const options = quote.matrix?.filter((v) => v.label === 'White / ' + size)
  if (options?.length !== 1) return null
  const v = options[0]
  if (
    !v.stock ||
    !v.cost ||
    v.cost < 1 ||
    !Number.isSafeInteger(v.cost) ||
    !v.shipping.length ||
    v.shipping.some((n) => !Number.isSafeInteger(n) || n < 0)
  )
    return null
  const shipping = Math.min(...v.shipping)
  const price = Math.max(2495, v.cost + 500)
  const total = price + shipping
  if (total > 50000) return null
  const key = createHash('sha256')
    .update(JSON.stringify(['crew54', actor, day, binding, design, size, v.cost, shipping, price]))
    .digest('hex')
    .slice(0, 28)
  return { price, shipping, total, key }
}
