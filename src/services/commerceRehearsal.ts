import { availableCart } from './cartAvailability'
import { parseSquareWebhookEvent } from '../lib/payments/providers/square'
import { parsePrintifyWebhookEvent } from '../lib/fulfillment/providers/printify'

// Isolated fixtures. No credentials, provider clients, order writes or live callbacks.
export function rehearsal() {
  const cart = [
    { product: { id: 1, enableVariants: true }, variant: { id: 2, inventory: 1 }, quantity: 1 },
  ]
  const paid = {
    id: 'pay-test',
    reference_id: 'cart-test',
    order_id: 'order-test',
    status: 'COMPLETED',
    amount_money: { amount: 2500, currency: 'USD' },
  }
  const payment = (amount: number, eventId: string) =>
    parseSquareWebhookEvent(
      JSON.stringify({
        event_id: eventId,
        type: 'payment.updated',
        data: { object: { payment: { ...paid, amount_money: { amount, currency: 'USD' } } } },
      }),
    )
  const shipment = (
    type: string,
    id = 'cart-test',
    shop = 42,
    sku = 'TEST-M',
    tracking = 'TRACK-1',
  ) =>
    parsePrintifyWebhookEvent(
      JSON.stringify({
        type: 'order:' + type,
        resource: {
          id: 'supplier-test',
          data: {
            external_id: id,
            shop_id: shop,
            skus: [sku],
            carrier: { tracking_number: tracking },
          },
        },
      }),
    )
  const results: { label: string; pass: boolean }[] = []
  const check = (label: string, pass: boolean) => results.push({ label, pass })
  check('Cart and duplicate quantity', availableCart(cart) && !availableCart([...cart, ...cart]))
  function ledger() {
    const state = { balance: 0, orders: 0, status: 'waiting', stock: 1, track: '' }
    function receive(p: ReturnType<typeof payment>) {
      if (
        !p ||
        p.ref !== paid.reference_id ||
        p.externalId !== paid.order_id ||
        p.status !== 'completed' ||
        p.amountCents !== 2500 ||
        state.orders
      )
        return
      state.balance += p.amountCents
      state.stock--
      state.orders++
      state.status = 'paid'
    }
    function send(s: ReturnType<typeof shipment>) {
      if (
        !s ||
        s.externalOrderId !== paid.reference_id ||
        s.providerOrderId !== 'supplier-test' ||
        s.shopId !== '42' ||
        s.skus?.[0] !== 'TEST-M'
      )
        return
      if (s.status === 'cancelled' && state.status === 'paid') state.status = 'cancelled'
      if (s.status === 'shipped' && state.status === 'paid' && s.trackingNumber) {
        state.status = 'shipped'
        state.track = s.trackingNumber
      }
      if (s.status === 'delivered' && state.status === 'shipped') state.status = 'delivered'
    }
    function refund(status: string, amount: number) {
      const r = parseSquareWebhookEvent(
        JSON.stringify({
          event_id: 'refund-1',
          type: 'refund.created',
          data: {
            object: {
              refund: { payment_id: paid.id, status, amount_money: { amount, currency: 'USD' } },
            },
          },
        }),
      )
      if (
        r?.externalId === paid.id &&
        r.status === 'refunded' &&
        status === 'COMPLETED' &&
        amount === state.balance &&
        state.status === 'cancelled'
      ) {
        state.balance -= amount
        state.stock++
        state.status = 'refunded'
      }
    }
    return { state, receive, send, refund }
  }
  const a = ledger()
  a.receive(payment(2499, 'bad'))
  check('Reject a short payment', a.state.orders === 0)
  for (const id of ['ok', 'ok', 'retry']) a.receive(payment(2500, id))
  check(
    'One payment after three callbacks',
    a.state.orders === 1 && a.state.balance === 2500 && a.state.stock === 0,
  )
  a.send(shipment('shipped', 'wrong'))
  check('Ignore an unrelated shipment', a.state.status === 'paid')
  a.send(shipment('shipment:created'))
  a.send(shipment('delivered'))
  a.send(shipment('cancelled'))
  check(
    'Keep tracking and reject late cancellation',
    a.state.track === 'TRACK-1' && a.state.status === 'delivered',
  )
  const b = ledger()
  b.receive(payment(2500, 'other'))
  b.send(shipment('canceled'))
  b.refund('PENDING', 2500)
  b.refund('COMPLETED', 1)
  check(
    'Cancellation awaits a full refund',
    b.state.status === 'cancelled' && b.state.balance === 2500,
  )
  b.refund('COMPLETED', 2500)
  b.refund('COMPLETED', 2500)
  check(
    'Refund once and restore stock',
    b.state.balance === 0 && b.state.stock === 1 && b.state.status === 'refunded',
  )
  const c = ledger()
  c.send(shipment('shipment:created'))
  check('Ignore shipment before payment', c.state.status === 'waiting' && !c.state.track)
  c.receive(payment(2500, 'handoff'))
  c.send(shipment('shipment:created', 'cart-test', 99))
  c.send(shipment('shipment:created', 'cart-test', 42, 'TEST-XL'))
  c.send(shipment('shipment:created', 'cart-test', 42, 'TEST-M', ''))
  c.send(shipment('delivered'))
  check(
    'Reject wrong shop, size, missing tracking and premature delivery',
    c.state.status === 'paid' && !c.state.track,
  )
  c.send(shipment('shipment:created'))
  c.send(shipment('shipment:created', 'cart-test', 42, 'TEST-M', 'TRACK-2'))
  check(
    'Preserve original tracking across retries',
    c.state.status === 'shipped' && c.state.track === 'TRACK-1',
  )
  b.send(shipment('shipment:created'))
  check(
    'Ignore shipment after refund',
    b.state.status === 'refunded' && !b.state.track && b.state.stock === 1,
  )
  const d = ledger()
  d.receive(payment(2500, 'review'))
  d.send(shipment('shipment:created'))
  d.send(shipment('canceled'))
  d.refund('COMPLETED', 2500)
  check(
    'Hold a cancellation after dispatch for review',
    d.state.status === 'shipped' && d.state.balance === 2500 && d.state.stock === 0,
  )
  const e = ledger()
  e.receive(payment(2500, 'failed-refund'))
  e.send(shipment('canceled'))
  e.refund('FAILED', 2500)
  e.receive(payment(2500, 'late-payment'))
  check(
    'Keep stock reserved after a failed refund and late payment retry',
    e.state.status === 'cancelled' &&
      e.state.stock === 0 &&
      e.state.orders === 1 &&
      e.state.balance === 2500,
  )
  e.refund('COMPLETED', 2500)
  e.send(shipment('delivered'))
  check(
    'Require refund confirmation and ignore stale delivery',
    e.state.status === 'refunded' && e.state.stock === 1 && e.state.balance === 0,
  )
  return results
}
