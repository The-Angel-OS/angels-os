'use client'
import { useState, useEffect } from 'react'
import { money } from '@/services/quoteMath'
import { requiredPrice, type Quote } from '@/services/supplierQuotes'
const usd = (n: number) => (n / 100).toLocaleString('en-US', { currency: 'USD', style: 'currency' })
const labels = [
  'Shipping you cover',
  'Fixed processing fee',
  'Processing rate (%)',
  'Expected return loss',
  'Ad cost per order',
  'Target profit',
]
function Pricing({ quote: q }: { quote: Quote }) {
  const [data, set] = useState(['', '', '', '', '', ''])
  const values = data.map(money)
  const [ship, fixed, bps, reserve, ads, target] = values as number[]
  const valid =
    values.every((v) => v !== null) && bps < 10000 && q.cost !== null && q.price !== null
  const expense = valid ? q.cost! + ship + fixed + reserve + ads : 0
  const price = valid ? requiredPrice(expense + target, bps) : null
  return (
    <div className="space-y-3">
      <p>
        Enter USD per order except the percentage. Enter zero only for a cost you know is zero.
        Include any other per-order costs in your estimates.
      </p>
      <div className="grid gap-2 sm:grid-cols-3">
        {labels.map((label, i) => (
          <label key={label}>
            {label}
            <input
              inputMode="decimal"
              value={data[i]}
              className="block w-full rounded border bg-background p-2"
              onChange={(e) => set(data.map((v, j) => (i === j ? e.target.value : v)))}
            />
          </label>
        ))}
      </div>
      <div aria-live="polite" className="rounded bg-muted p-3">
        {price === null ? (
          'Complete all fields with nonnegative amounts, up to two decimals, and a rate under 100%.'
        ) : (
          <>
            <p>
              Estimated contribution at saved price ·{' '}
              {usd(q.price! - expense - Math.round((q.price! * bps) / 10000))}
            </p>
            <strong>Minimum price for your target · {usd(price)}</strong>
            <p>
              {price > q.price!
                ? usd(price - q.price!) + ' above the saved price'
                : 'Saved price covers the entered target'}
            </p>
          </>
        )}
      </div>
    </div>
  )
}
export function SupplierCheck() {
  const [rows, setRows] = useState<Quote[]>([]),
    [message, note] = useState(''),
    [busy, wait] = useState(false),
    [page, select] = useState(1)
  useEffect(() => {
    if (location.hash === '#supplier-check')
      document.getElementById('supplier-check')?.setAttribute('open', '')
  }, [])
  async function check() {
    wait(true)
    setRows([])
    note('Checking the connected catalog…')
    try {
      const r = await fetch('/api/fulfillment-ops/pod/status?view=costs&page=' + page, {
        cache: 'no-store',
        credentials: 'same-origin',
        redirect: 'error',
      })
      if (!r.ok) {
        note(
          r.status === 409
            ? 'Connect Printify first.'
            : r.status === 403
              ? 'Manager access required.'
              : 'Could not check the catalog. Retry later.',
        )
        return
      }
      const data = await r.json()
      if (!Array.isArray(data.quotes)) throw Error()
      setRows(data.quotes)
      note(
        data.quotes.length
          ? 'Checked ' + new Date(data.checked).toLocaleString() + ' · page ' + page
          : 'No Printify drafts in this portal.',
      )
    } catch {
      note('The check failed. No price was changed.')
    } finally {
      wait(false)
    }
  }
  return (
    <details id="supplier-check" className="mb-4 space-y-3 rounded-xl border p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Printify · check costs and pricing</summary>
      <p>
        Compare the 20 latest drafts with one page of 50 supplier products. Try the next page for
        missing items. Only managers can request this check. Results stay on this page. No orders,
        price edits or publications.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <label>
          Catalog page{' '}
          <input
            type="number"
            min={1}
            max={100}
            disabled={busy}
            className="w-20 rounded border bg-background p-2"
            value={page}
            onChange={(e) => {
              setRows([])
              note('')
              select(Number(e.target.value))
            }}
          />
        </label>
        <button
          type="button"
          className="rounded bg-primary px-4 py-2 text-primary-foreground"
          disabled={busy || page < 1 || page > 100 || !Number.isInteger(page)}
          onClick={check}
        >
          Check supplier
        </button>
      </div>
      <p role="status">{message}</p>
      {rows.map((q, i) => (
        <article key={i} className="space-y-2 rounded-lg border p-3">
          <strong>{q.title}</strong>
          {q.issue ? (
            <p>Hold · {q.issue}</p>
          ) : (
            <>
              <p>
                Price {usd(q.price!)} · Unit cost {usd(q.cost!)} · Difference {usd(q.available!)}{' '}
                before other costs
              </p>
              <details>
                <summary className="cursor-pointer underline">Calculate a target price</summary>
                <Pricing quote={q} />
              </details>
            </>
          )}
        </article>
      ))}
    </details>
  )
}
