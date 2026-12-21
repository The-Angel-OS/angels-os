type Item = {
  id?: number | string
  availableUntil?: string | null
  inventory?: number | null
  enableVariants?: boolean | null
}
export function availableCart(
  lines: { product?: Item; variant?: Item | null; quantity: unknown }[],
  now = Date.now(),
) {
  const totals = new Map<string, number>()
  for (const { product, variant, quantity } of lines) {
    if (
      !product?.id ||
      (product.availableUntil != null && !(Date.parse(product.availableUntil) > now))
    )
      return false
    if (product.enableVariants && !variant?.id) return false
    const item = variant ?? product
    const key = String(product.id) + '/' + (variant?.id ?? '')
    const total = (totals.get(key) ?? 0) + Number(quantity)
    if (
      !Number.isSafeInteger(total) ||
      total < 1 ||
      (item.inventory != null && !(total <= Number(item.inventory)))
    )
      return false
    totals.set(key, total)
  }
  return true
}
