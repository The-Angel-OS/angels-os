'use client'
import { useState, useEffect } from 'react'
import { money } from '@/services/quoteMath'
import {marginRange,compareDelivery,deliveryRange,type DeliveryCard as Quote} from '@/services/merchantMath'
import { requiredPrice } from '@/services/supplierQuotes'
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
<div className="mt-3 rounded-lg bg-muted/60 p-3">
 <h4 className="font-semibold">If you cover US delivery</h4>
 {compareDelivery(q).length?<><p>One item · catalog rates before fees, taxes and returns. Choose a rate to fill the worksheet.</p>
 <div className="mt-2 grid gap-2 sm:grid-cols-3">{compareDelivery(q).map(({shipping,delivered,remainder})=>
 <button className="space-y-1 rounded border bg-background p-3 text-left hover:border-primary" key={shipping} type="button"
 aria-pressed={data[0]===(shipping/100).toFixed(2)} onClick={()=>set(current=>[(shipping/100).toFixed(2),...current.slice(1)])}>
 <span className="block">Shipping {usd(shipping)}</span><span className="block">Delivered {usd(delivered)}</span>
 <strong className={remainder<=0?'block text-destructive':'block'}>{remainder<0?usd(-remainder)+' short':usd(remainder)+' left'}</strong></button>)}</div></>:<p>Rate unverified. Enter a confirmed shipping quote below.</p>}
 </div>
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
  const [brief,show]=useState('')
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
    setRows([]);show('')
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
      if(data.version!==1||!data.summary)throw Error()
      setRows(data.quotes)
      const {checked,losses,unresolved}=data.summary
      show([checked+' drafts with US rates',losses+' at or below break-even on every rate before fees',unresolved+' unresolved',data.sandbox].filter(Boolean).join(' · '))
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
        price edits or publications. Rates cover the first six distinct supplier and product combinations on a page.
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
              setRows([]);show('')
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
      {brief&&<p className="rounded border p-3">{brief}</p>}
      {rows.map((q, i) => (
        <article key={i} className="space-y-2 rounded-lg border p-3">
          <strong>{q.title}</strong>
          {q.matrix?.length ? <VariantTable quote={q}/> : null}
          {q.issue ? (
            <p>Hold · {q.issue}</p>
          ) : (
            <>
              <p>
                Price {usd(q.price!)} · Unit cost {usd(q.cost!)} · Difference {usd(q.available!)}{' '}
                before other costs
              </p>
              <DeliveryRange quote={q}/>
              <details open={rows.length<=2}>
                <summary className="cursor-pointer underline">{q.usRates.length?'US shipping and target price':'Enter a shipping quote and calculate'}</summary>
                <Pricing quote={q} />
              </details>
            </>
          )}
        </article>
      ))}
    </details>
  )
}

function DeliveryRange({quote}:{quote:Quote}){
 const r=deliveryRange(quote)
 if(!r)return null
 return <p className="rounded border p-3">{r.high<=0?'Hold · No rate leaves a positive margin. ':''}Covering one US shipment leaves {usd(r.low)} to {usd(r.high)} per item. Best margin {r.bestPercent}%. Break-even across all listed rates starts at {usd(r.floor)} before fees, taxes, ads and returns.</p>
}

function VariantTable({quote}:{quote:Quote}){
 const [price,set]=useState('24.95')
 const cents=money(price)
 return <details className="border rounded-lg p-3">
   <summary className="cursor-pointer font-medium">{quote.matrix?.length} supplier variants · Compare delivery margins</summary>
   <p className="mt-3 text-sm">Read-only catalog check. Amounts assume one US shipment paid by the shop. Fees, tax and returns are excluded. This worksheet changes no prices.</p>
   <label>Test price in USD <input className="w-24 border bg-background p-2" inputMode="decimal" value={price} onChange={e=>set(e.target.value)}/></label>
   <div className="overflow-x-auto"><table className="w-full text-left text-sm">
   <thead><tr>{['Variant','Catalog price','Unit cost','US shipping','After delivery'].map(h=><th className="py-2 pr-4" key={h}>{h}</th>)}</tr></thead>
   <tbody>{quote.matrix?.map((row,i)=>{
     const range=cents==null?null:marginRange(row,cents)
     return <tr key={i} className="border-t"><td className="py-2 pr-4">{row.label}{!row.stock?' · Unavailable':''}</td>
       <td>{row.retail?usd(row.retail):'—'}</td><td>{row.cost?usd(row.cost):'—'}</td><td>{row.shipping.map(usd).join(' / ')||'Unverified'}</td>
       <td className={range&&range[0]<=0?'text-destructive':''}>{range?range.map(usd).join(' – '):'Review'}</td></tr>
   })}</tbody></table></div>
 </details>
}
