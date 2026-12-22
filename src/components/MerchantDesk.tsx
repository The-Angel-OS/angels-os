'use client'
import { useState, useRef, useEffect } from 'react'
import {
  type ShippingPreference,
  shippingPreference,
  previewFreight,
  validPolicy,
  type Policy,
} from './merchantPlan'
const usd = (n: number) => (n < 0 ? '−$' : '$') + (Math.abs(n) / 100).toFixed(2)
const input = {
  background: '#15303a',
  border: '1px solid #557d85',
  borderRadius: 9,
  padding: 10,
  minHeight: 44,
  color: '#f2fcff',
  maxWidth: '100%',
}
type Props = {
  origin?: string
  token?: () => string | null | undefined
  question?: string
  space?: string
  channel?: string
  user?: string
}
type Basket = {
  id: number
  title: string
  current: number
  cost: number
  shipping: number
  terms: Policy
  amount: number
  floor: number
  left: number
  example: boolean
  key?: string
  approved?: boolean
  proposal?: string
}
type Result = {
  preference?: ShippingPreference
  advice?: string[]

  baskets?: Basket[]
  delivery?: {
    product: number
    proposal: string
    code: 'dc' | 'ny'
    checked: string
    options: { id: string; label: string; cents: number }[]
  }
  site: number
  owner: number
  policy: Policy | null
  revision: string
  lines: string[]
  confirm?: string
  message: string
}
export function MerchantDesk({
  origin = '',
  token,
  question = 'Show merchant desk',
  space,
  channel,
  user,
}: Props) {
  const [data, set] = useState<Result | null>(null),
    [status, say] = useState(''),
    [values, edit] = useState<string[]>(['', '', '', ''])
  const pending = useRef<AbortController | null>(null)
  const session = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    function clear() {
      pending.current?.abort()
      pending.current = null
      set(null)
      say('')
      edit(['', '', '', ''])
    }
    window.addEventListener('nimue:portal', clear)
    window.addEventListener('storage', clear)
    window.addEventListener('pagehide', clear)
    document.addEventListener('visibilitychange', clear)
    return () => {
      pending.current?.abort()
      window.removeEventListener('nimue:portal', clear)
      window.removeEventListener('storage', clear)
      window.removeEventListener('pagehide', clear)
      document.removeEventListener('visibilitychange', clear)
    }
  }, [])
  async function run(
    action:
      | 'load'
      | 'save'
      | 'confirm'
      | 'rehearse'
      | 'approve'
      | 'quote'
      | 'reconcile'
      | 'remember',
    policy?: Policy,
    basket?: Basket,
    destination?: 'dc' | 'ny',
    preference?: ShippingPreference,
  ) {
    if (pending.current) return
    const jwt = token?.()
    if (
      (token && (!jwt || !/^https:\/\/([a-z0-9-]+\.)?spacesangels\.com$/.test(origin))) ||
      (!token && origin) ||
      (action !== 'load' && session.current !== jwt)
    ) {
      set(null)
      say('Reopen on your portal.')
      return
    }
    const abort = new AbortController()
    pending.current = abort
    say('Checking…')
    try {
      const response = await fetch(origin + '/api/merchant-desk', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(jwt ? { Authorization: 'JWT ' + jwt } : {}),
        },
        cache: 'no-store',
        redirect: 'error',
        credentials: token ? 'omit' : 'same-origin',
        signal: abort.signal,
        body: JSON.stringify({
          preference,
          action,
          product: basket?.id,
          key: basket?.key,
          proposal: basket?.proposal,
          reviewed: action === 'approve',
          destination,
          question,
          space,
          channel,
          policy,
          owner: data?.owner,
          site: data?.site,
          revision: data?.revision,
        }),
      })
      if (!response.ok)
        throw Error(
          response.status === 409
            ? 'Refresh before confirming. The record changed.'
            : 'Check portal access and the requested record.',
        )
      const card: Result = await response.json()
      if (abort.signal.aborted || document.hidden || jwt !== token?.()) return
      if (
        !card ||
        !Array.isArray(card.lines) ||
        (user && String(card.owner) !== user) ||
        (card.policy && !validPolicy(card.policy))
      )
        throw Error('Unexpected dashboard response.')
      if (action === 'remember') {
        if (
          !data ||
          card.owner !== data.owner ||
          card.site !== data.site ||
          !shippingPreference(card.preference)
        )
          throw Error('Refresh the desk and retry.')
        set({ ...data, preference: card.preference })
        say(card.message)
        return
      }
      session.current = jwt
      set(card)
      say(card.message)
      const p = card.policy
      edit(
        p
          ? [p.target, p.fixed, p.rate, p.reserve].map((n) => (n / 100).toFixed(2))
          : ['', '', '', ''],
      )
    } catch (e) {
      if (!abort.signal.aborted) {
        set(null)
        say(e instanceof Error ? e.message : 'Unable to load.')
      }
    } finally {
      if (pending.current === abort) pending.current = null
    }
  }
  const [target, fixed, rate, reserve] = values.map((v) =>
    /^\d{1,4}(?:\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : NaN,
  )
  const policy = { target, fixed, rate, reserve }
  return (
    <section
      style={{
        borderRadius: 14,
        padding: 16,
        background: '#0e222b',
        color: '#d9f7ed',
        maxHeight: '56vh',
        overflow: 'auto',
        marginBottom: 14,
      }}
    >
      <button type="button" style={input} onClick={() => run('load')}>
        {data ? 'Refresh merchant desk' : 'Open merchant desk · pricing policy'}
      </button>
      <div role="status">{status}</div>
      {data && (
        <>
          <details open={/^(check|diagnose)/i.test(question.trim())}>
            <summary>Leo · Shop checks</summary>
            {data.advice?.map((item) => (
              <p key={item}>{item}</p>
            ))}
            <p>Read-only checks. Retry after a correction to verify it.</p>
            <button type="button" style={input} onClick={() => run('load')}>
              Recheck shop
            </button>
          </details>
          {data.baskets?.length ? (
            <p>
              Choose a draft, then open Buyer preview to compare delivery or save your shipping
              preference.
            </p>
          ) : null}
        </>
      )}
      {data && (
        <>
          <p>
            Portal #{data.site} ·{' '}
            {data.policy ? 'Target ' + usd(data.policy.target) + ' per order' : 'No saved policy'}
          </p>
          {data.baskets?.some((b) => b.key) && !token && !origin && (
            <button
              type="button"
              style={input}
              disabled={status === 'Checking…'}
              onClick={() => run('reconcile')}
            >
              Compare Printify orders · read only
            </button>
          )}
          {data.confirm && (
            <button type="button" style={input} onClick={() => run('confirm')}>
              Confirm {data.confirm}
            </button>
          )}
          {data.baskets?.map((b) => (
            <details
              key={b.proposal || b.key || b.id}
              style={{
                border: '1px solid #557d85',
                borderRadius: 10,
                padding: 12,
                marginBottom: 10,
              }}
            >
              <summary style={{ cursor: 'pointer' }}>
                Review checkout #{b.id} · {usd(b.amount)} · {usd(b.left)} left
              </summary>
              <p>
                <strong>{b.title}</strong> × 1
              </p>
              <p>Printify variant and US shipping profile matched. Availability can change.</p>
              <p>
                Draft {usd(b.current)} · Minimum {usd(b.floor)} · Trial price {usd(b.amount)}
              </p>
              <p>
                {b.example ? 'Example only · No saved targets' : 'Saved targets'} ·{' '}
                {(b.terms.rate / 100).toFixed(2)}% + {usd(b.terms.fixed)} processing ·{' '}
                {usd(b.terms.reserve)} reserve · {usd(b.terms.target)} target
              </p>
              <dl>
                {[
                  ['Trial subtotal', b.amount],
                  ['Production', -b.cost],
                  ['US shipping paid by shop', -b.shipping],
                  [
                    'Estimated processing',
                    -b.terms.fixed - Math.round((b.amount * b.terms.rate) / 10000),
                  ],
                  ['Reserve', -b.terms.reserve],
                  ['Left before taxes', b.left],
                ].map(([label, n]) => (
                  <div
                    key={label}
                    style={{ display: 'flex', gap: 12, justifyContent: 'space-between' }}
                  >
                    <dt>{label}</dt>
                    <dd>
                      {Number(n) < 0 ? '−' : ''}
                      {usd(Math.abs(Number(n)))}
                    </dd>
                  </div>
                ))}
              </dl>
              <p>
                No price changes or supplier orders. Shipping uses the highest listed US first-item
                rate.
              </p>
              {b.proposal && (
                <div style={{ borderTop: '1px solid #557d85', paddingBlock: 10 }}>
                  {b.approved ? (
                    <strong>Reviewed {usd(b.amount)} · draft price unchanged</strong>
                  ) : (
                    <details key={b.proposal}>
                      <summary style={{ cursor: 'pointer' }}>
                        Review Leo’s proposed {usd(b.amount)}
                      </summary>
                      <p>
                        Record approval for draft #{b.id} at {usd(b.amount)}. This only saves a
                        review. Nothing will be repriced or published.
                      </p>
                      <button
                        type="button"
                        style={input}
                        disabled={status === 'Checking…'}
                        onClick={() => run('approve', undefined, b)}
                      >
                        Approve proposal only · {usd(b.amount)}
                      </button>
                    </details>
                  )}
                </div>
              )}
              <details
                style={{ background: '#f5f6ef', color: '#123138', padding: 14, borderRadius: 10 }}
              >
                <summary style={{ cursor: 'pointer', fontWeight: 700 }}>
                  Buyer preview · Sandbox
                </summary>
                <h3>Order summary</h3>
                <p>{b.title} × 1</p>
                <p>Trial price includes shipping · Tax excluded</p>
                <strong>Test total {usd(b.amount)}</strong>
                <p>
                  No real payment or shipment. Compare shipping to a public sample address below.
                </p>
                {b.proposal && (
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {(['dc', 'ny'] as const).map((code) => (
                      <button
                        type="button"
                        key={code}
                        style={input}
                        disabled={status === 'Checking…'}
                        onClick={() => run('quote', undefined, b, code)}
                      >
                        {code === 'dc' ? 'Quote Washington DC 20500' : 'Quote New York NY 10018'}
                      </button>
                    ))}
                  </div>
                )}
                {b.key && !token && !origin && (
                  <>
                    <p>
                      Square Sandbox uses a test card and refunds the full amount. Repeating this
                      quote today rechecks the same test (UTC).
                    </p>
                    <button
                      type="button"
                      style={input}
                      disabled={status === 'Checking…'}
                      onClick={() => run('rehearse', undefined, b)}
                    >
                      Test {usd(b.amount)} and refund in Sandbox
                    </button>
                  </>
                )}
              </details>
              {status.startsWith('#' + b.id + ' ·') && <p role="note">{status}</p>}
              {data.delivery?.product === b.id &&
                data.delivery.proposal === b.proposal &&
                status !== 'Checking…' && (
                  <section aria-label="Shipping comparison" style={{ marginTop: 12 }}>
                    <strong>
                      Printify ·{' '}
                      {data.delivery.code === 'dc' ? 'Washington DC 20500' : 'New York NY 10018'}
                    </strong>
                    <p>
                      One shirt at {usd(b.amount)} ·{' '}
                      {new Date(data.delivery.checked).toLocaleTimeString()}
                    </p>
                    <FreightPreview
                      key={[b.id, b.proposal, data.delivery.code, data.delivery.checked].join(':')}
                      basket={b}
                      delivery={data.delivery}
                      saved={shippingPreference(data.preference)}
                      remember={(value) => run('remember', undefined, undefined, undefined, value)}
                    />
                  </section>
                )}
            </details>
          ))}
          {data.lines.map((line, i) => (
            <p key={i} style={{ margin: '8px 0', borderTop: '1px solid #34525b', paddingTop: 8 }}>
              {line}
            </p>
          ))}
          <details>
            <summary>Set portal targets</summary>
            <p>
              One unit, highest listed US shipping. Enter zero only when appropriate. Changes affect
              estimates only.
            </p>
            {[
              'Target contribution ($)',
              'Fixed fee ($)',
              'Processing rate (%)',
              'Other costs and reserve ($)',
            ].map((name, i) => (
              <label key={name} style={{ display: 'block', marginTop: 8 }}>
                {name}
                <input
                  inputMode="decimal"
                  style={{ ...input, width: '100%' }}
                  value={values[i]}
                  onChange={(e) => edit(values.map((v, j) => (i === j ? e.target.value : v)))}
                />
              </label>
            ))}
            <button
              type="button"
              disabled={!validPolicy(policy)}
              style={{ ...input, marginTop: 8, opacity: validPolicy(policy) ? 1 : 0.5 }}
              onClick={() => run('save', policy)}
            >
              Save portal targets
            </button>
          </details>
          <small>
            Try “Propose draft prices”, “Preview product 42 at $24.95”, “Set category 3 to media” or
            “Label media 17 with category 3” in your private Leo chat. Use the IDs shown for your
            portal.
          </small>
        </>
      )}
    </section>
  )
}

const journey = [
  ['Awaiting approval', 'Check the variant and delivery address before release.'],
  ['In production', 'The printer is preparing the shirt. Tracking is still pending.'],
  ['Shipped', 'Sample tracking reference DEMO-001. Check for a carrier scan.'],
  ['Delivered', 'Confirm receipt or investigate a missing delivery.'],
] as const

function FreightPreview({
  basket,
  delivery,
  saved,
  remember,
}: {
  saved?: ShippingPreference
  remember: (value: ShippingPreference) => void
  basket: Basket
  delivery: NonNullable<Result['delivery']>
}) {
  const [mode, change] = useState<string>(saved?.mode ?? 'included')
  const [limit, update] = useState(
    saved?.mode === 'split' ? (saved.limit / 100).toFixed(2) : '5.00',
  )
  const [step, move] = useState(0)
  const valid = /^\d{1,5}(?:\.\d{1,2})?$/.test(limit)
  const cap = mode === 'included' ? null : mode === 'buyer' ? 0 : Math.round(Number(limit) * 100)
  return (
    <>
      <label>
        Shipping policy · preview only
        <select
          style={{ ...input, display: 'block', width: '100%' }}
          value={mode}
          onChange={(e) => change(e.target.value)}
        >
          <option value="included">Shop pays all shipping</option>
          <option value="buyer">Buyer pays all shipping</option>
          <option value="split">Shop pays up to a limit</option>
        </select>
      </label>
      {mode === 'split' && (
        <label>
          Shop limit in USD
          <input
            style={input}
            inputMode="decimal"
            value={limit}
            onChange={(e) => update(e.target.value)}
            aria-invalid={!valid}
          />
        </label>
      )}
      {mode === 'split' && !valid ? (
        <p role="alert">Enter a dollar amount from 0 to 99999.99.</p>
      ) : (
        <div aria-live="polite">
          {delivery.options.map((rate) => {
            const plan = previewFreight(basket.terms, basket.cost, basket.amount, rate.cents, cap)
            if (!plan) return <p key={rate.id}>Check the price and shipping amounts.</p>
            return (
              <div key={rate.id} style={{ borderBottom: '1px solid #557d85', padding: '10px 0' }}>
                <strong>
                  {rate.label} · {usd(rate.cents)}
                </strong>
                <div>
                  Shop covers {usd(plan.seller)} · Buyer adds {usd(plan.buyer)}
                </div>
                <div>
                  Buyer total {usd(plan.total)} · Shop keeps {usd(plan.left)}
                  {plan.meets ? '' : ' · below target'}
                </div>
              </div>
            )
          })}
        </div>
      )}
      <p>
        Before tax, including estimated fees. Checkout is unchanged. The draft still budgets{' '}
        {usd(basket.shipping)} for shipping.
      </p>
      <button
        type="button"
        style={input}
        disabled={
          (mode === 'split' && !valid) ||
          (saved?.mode === mode && saved.limit === (cap ?? 0) && mode === 'split') ||
          (saved?.mode === mode && mode !== 'split')
        }
        onClick={() => {
          const value = shippingPreference({ mode, limit: cap ?? 0 })
          if (value) remember(value)
        }}
      >
        Save my preview preference
      </button>
      <p>
        {saved
          ? 'Saved for this portal · ' +
            (saved.mode === 'included'
              ? 'Shop pays'
              : saved.mode === 'buyer'
                ? 'Buyer pays'
                : 'Shop covers up to ' + usd(saved.limit))
          : 'No saved preference for this portal.'}{' '}
        Only the payment split is remembered. Sample quotes expire when you leave.
      </p>
      <details>
        <summary>Rehearse tracking · simulated order</summary>
        <p aria-live="polite">
          <strong>
            {step + 1} / {journey.length} · {journey[step]![0]}
          </strong>
          <br />
          {journey[step]![1]}
        </p>
        <button type="button" style={input} onClick={() => move((step + 1) % journey.length)}>
          {step === journey.length - 1 ? 'Restart simulation' : 'Next simulated event'}
        </button>
        <p>Example events only. No supplier or carrier is contacted.</p>
      </details>
    </>
  )
}
