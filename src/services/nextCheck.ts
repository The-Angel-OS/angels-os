export type Signal = { kind: string; hits: number }
export function nextCheck(rows: Signal[] | undefined) {
  if (!rows) return 'Feedback unavailable. Check the collector before drawing conclusions.'
  const sum = (kind: string) =>
    rows.filter((r) => r.kind === kind).reduce((n, r) => n + Number(r.hits), 0)
  if (!rows.length)
    return 'No optional reports yet. Start a consented walkthrough from a public story.'
  if (sum('handoff')) return 'Checkout opened. Verify payment and order records separately.'
  if (sum('basket'))
    return 'Cart activity without checkout starts. Test the cart, shipping quote and checkout link.'
  if (sum('product'))
    return 'Product views without cart additions. Review price, stock and delivery terms.'
  if (sum('sign')) return 'Sign clicks without product views. Check the destination on mobile.'
  return 'Review the link from a story to its product. These totals do not identify individual drop-offs.'
}
