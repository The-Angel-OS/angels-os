import { isOrderPaid } from './orderPaid'
type Row = {
  id: number
  tenant?: number | { id: number } | null
  status?: string
  fulfillment?:
    | { fulfillmentStatus: string; trackingNumber?: string | null; shippedAt?: string | null }[]
    | null
}
type Flag = { id: number; kind: 'Routing' | 'Tracking' | 'Payment'; action: string }
export function exceptionQueue(rows: Row[], tenant: number) {
  const flags: Flag[] = []
  if (!Number.isSafeInteger(tenant) || tenant < 1) return flags
  for (const row of rows) {
    const id = row.id
    if (
      (typeof row.tenant === 'object' ? row.tenant?.id : row.tenant) !== tenant ||
      !Number.isSafeInteger(id)
    )
      continue
    const items = row.fulfillment ?? []
    const paid = isOrderPaid(row.status)
    const dispatched = items.filter(
      (i) => i.shippedAt || ['shipped', 'delivered'].includes(i.fulfillmentStatus),
    )
    if (paid && items.some((i) => ['pending_match', 'rejected'].includes(i.fulfillmentStatus)))
      flags.push({
        id,
        kind: 'Routing',
        action:
          'Unmatched or rejected item. Verify the maker and check for an existing handoff before rerouting.',
      })
    if (dispatched.some((i) => !i.trackingNumber?.trim()))
      flags.push({
        id,
        kind: 'Tracking',
        action:
          'Dispatch without tracking. Confirm pickup or carrier details before notifying the customer.',
      })
    if (
      (paid && items.some((i) => i.fulfillmentStatus === 'cancelled')) ||
      (['refunded', 'cancelled'].includes(row.status || '') && dispatched.length)
    )
      flags.push({
        id,
        kind: 'Payment',
        action:
          'Payment and fulfillment need review. Compare dispatch, returns and refund totals before taking action.',
      })
  }
  return flags
}
