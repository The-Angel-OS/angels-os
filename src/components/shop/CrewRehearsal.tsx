'use client'
import React, { useState } from 'react'
type Quote = { price: number; shipping: number; total: number; key: string; simulation?: string[] }
const usd = (n: number) => '$' + (n / 100).toFixed(2)
export function CrewRehearsal({ design, sizes }: { design: string; sizes: readonly string[] }) {
  const [size, choose] = useState('M')
  const [quote, review] = useState<Quote>()
  const [busy, wait] = useState(false)
  const [message, report] = useState('')
  async function run() {
    wait(true)
    report(quote ? 'Checking test payment and refund…' : 'Checking availability…')
    try {
      const res = await fetch('/api/crew-rehearsal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          design,
          size,
          action: quote ? 'confirm' : 'review',
          key: quote?.key,
        }),
      })
      if (!res.ok) throw Error()
      const data = await res.json()
      if (quote) {
        review(undefined)
        report(
          data.verified
            ? 'Square sandbox payment and full refund verified. Payment record reconciled.'
            : 'Sandbox refund unverified. Check Square before retrying.',
        )
      } else {
        review(data)
        report('One white shirt · lowest US catalog shipping rate · excludes tax')
      }
    } catch {
      review(undefined)
      report('Cannot verify this selection. Check the merchant dashboard before retrying.')
    } finally {
      wait(false)
    }
  }
  return (
    <section className="my-5 rounded-xl border p-4 space-y-3">
      <h2 className="font-semibold">Administrator checkout test · Square sandbox</h2>
      <p>Test prices only. No real charge, order or shipment.</p>
      <details>
        <summary className="cursor-pointer underline">Before opening checkout</summary>
        <ul className="list-disc pl-5">
          <li>Check each size against current supplier stock and production cost.</li>
          <li>Approve retail prices, destination shipping, tax and returns before selling.</li>
          <li>Verify order handoff and cancellation separately. Supplier access is read-only.</li>
        </ul>
        <a href="/dashboard/products" className="underline">
          Review products and margins
        </a>
      </details>
      <label>
        White · Size{' '}
        <select
          className="text-black bg-white p-2"
          disabled={busy}
          value={size}
          onChange={(e) => {
            choose(e.target.value)
            review(undefined)
            report('')
          }}
        >
          {sizes.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <p role="status">{message}</p>
      {quote?.simulation?.length ? (
        <details>
          <summary className="underline cursor-pointer">
            Fulfillment simulation · {quote.simulation.length} checks passed
          </summary>
          <p>Sample events only. No order sent to Printify.</p>
          <details>
            <summary className="cursor-pointer underline">What needs manual review?</summary>
            <dl className="space-y-2">
              <dt>Cancellation after dispatch</dt>
              <dd>
                Check carrier and supplier status. Keep inventory reserved until the return is
                resolved.
              </dd>
              <dt>Tracking numbers disagree</dt>
              <dd>
                Compare the original shipment and package IDs with the supplier. Check for split
                shipments before replacing tracking.
              </dd>
              <dt>Refund failed or pending</dt>
              <dd>
                Find the original payment in Square. Match the refund ID and full total before
                restoring stock. Do not issue a second refund while the first is pending.
              </dd>
            </dl>
          </details>
          <ul>
            {quote.simulation.map((label) => (
              <li key={label}>✓ {label}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {quote && (
        <p>
          {usd(quote.price)} + {usd(quote.shipping)} shipping = {usd(quote.total)} USD
        </p>
      )}
      <button
        className="p-2 rounded bg-amber-300 text-black"
        type="button"
        disabled={busy}
        onClick={run}
      >
        {quote ? 'Confirm sandbox payment and full refund' : 'Review test total'}
      </button>
    </section>
  )
}
