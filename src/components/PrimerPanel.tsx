'use client'
import {LeoOverview} from './LeoOverview'
import {roomRequest} from './roomRequest'
import { BookingPlan, planningIntent } from './BookingPlan'
import { localDay } from './photoDay'
import { questIntent, vehicleIntent } from './journalCommands'
import { MerchantDesk } from './MerchantDesk'
import { merchantIntent } from './merchantPlan'
import { TripBook } from './TripBook'
import { dayIntent } from './photoDay'
import { DayPanel } from './DayPanel'
import { useEffect, useRef, useState } from 'react'
import { decodeCard, preview, pricingPrompt, type Item } from './primerCard'

const money = (c: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(c / 100)
const field = {
  padding: '8px',
  borderRadius: 8,
  border: '1px solid #709591',
  background: '#102834',
  color: '#fff',
  maxWidth: '100%',
  minHeight: 42,
  font: 'inherit',
}
function Estimate({ item }: { item: Item }) {
  const [price, setPrice] = useState((item.price / 100).toFixed(2))
  const [rate, setRate] = useState(item.rates[0])
  const result = preview(item, rate, price)
  return (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, margin: '10px 0' }}>
        <label>
          US shipping
          <br />
          <select style={field} value={rate} onChange={(e) => setRate(Number(e.target.value))}>
            {item.rates.map((r) => (
              <option key={r} value={r}>
                {money(r)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Try a price ($)
          <br />
          <input
            style={{ ...field, width: 112 }}
            inputMode="decimal"
            autoComplete="off"
            value={price}
            maxLength={9}
            onChange={(e) => setPrice(e.target.value)}
            aria-invalid={!result}
          />
        </label>
      </div>
      <div aria-live="polite">
        {result ? (
          <>
            <strong style={{ color: result.remainder < 0 ? '#ffbb99' : '#92efce', fontSize: 17 }}>
              {result.remainder === 0
                ? 'Break-even'
                : money(Math.abs(result.remainder)) + (result.remainder < 0 ? ' short' : ' left')}
            </strong>
            <div>
              {money(item.cost)} print + {money(rate)} shipping = {money(result.delivered)}
            </div>
          </>
        ) : (
          'Enter a USD price with up to two decimal places.'
        )}
      </div>
      <small>
        One item · seller pays shipping · before fees, taxes and returns. Draft stays at{' '}
        {money(item.price)}.
      </small>
    </>
  )
}
type Props = {
  user: string
  space: string
  channel: string
  question: string
  origin: string
  token?: () => string | null | undefined
}
export function PrimerCard(props: Props) {
  const { user, space, channel, question, origin } = props
  if (!user || channel !== 'dm-' + user + '-leo' || !/^\d+$/.test(space)) return null
  const topic = /^(?:review|check) (?:my )?(drafts|publishing|recent media|media|uploads)[.!?]?$/i.exec(question.trim())
  if(topic) return <LeoOverview key={JSON.stringify([origin,user,space,channel,topic[1]])} {...props} topic={/drafts|publishing/i.test(topic[1])?'publishing':'media'} />
  if (/^(?:(?:show|open) (?:my |the )?)?(?:portal overview|portal focus|what needs attention)(?: here)?[.!?]?$/i.test(question.trim()))return <LeoOverview key={JSON.stringify([origin,user,space,channel])} {...props}/>
  if (/^(?:help me )?review (?:my )?(?:file ownership|older uploads|missing credits)[.!?]?$/i.test(question.trim())) {
 if(origin!==''&&!/^https:\/\/(?:[a-z0-9-]+\.)?spacesangels\.com$/i.test(origin))return null
 return <section aria-label="Leo file review"><h3>Review file ownership</h3>
 <p>Open Inspect files on {origin?new URL(origin).hostname:'this portal'}. Compare the date and channel with your original. For a private preview, use Journeys &amp; verified videos → Check older uploads on your sync portal.</p>
 <p>Select your own files, authorize review and submit to the portal queue. Open review history for findings. Keep disputed files separate. I cannot grant ownership or move files from chat.</p>
 <a href={origin+'/dashboard/my-nimue#my-files'} target="_blank" rel="noopener noreferrer">Inspect files ↗</a></section>
 }
 const request = roomRequest(question)
  const plan = request ? 'Space' : planningIntent(question)
  if (plan) return <BookingPlan key={JSON.stringify([origin, space, channel, question])} initial={plan} request={request} context={props} />
  if (merchantIntent(question))
    return <MerchantDesk key={JSON.stringify([origin, space, channel, question])} {...props} />
  const quest = questIntent(question)
  if (quest || vehicleIntent(question))
    return (
      <div style={{ maxHeight: '50vh', overflowY: 'auto', flexShrink: 0 }}>
        <TripBook
          key={JSON.stringify([origin, space, channel, question])}
          day={quest ? localDay(quest.date) : undefined}
          command={question.trim()}
          expectedOwner={Number(user)}
          origin={origin}
          token={props.token}
        />
      </div>
    )
  const intent = dayIntent(question)
  if (intent)
    return (
      <DayPanel
        key={JSON.stringify([origin, space, channel, question])}
        {...props}
        intent={intent}
      />
    )
  if (!pricingPrompt(question)) return null
  return <Panel key={JSON.stringify([origin, space, channel, question])} {...props} />
}
function Panel({ origin, space, channel, token }: Props) {
  const [items, set] = useState<Item[] | null>(null)
  const [index, select] = useState(0)
  const [status, say] = useState('')
  const request = useRef<AbortController | null>(null)
  function close() {
    request.current?.abort()
    set(null)
    select(0)
    say('')
  }
  useEffect(() => {
    const names = ['pagehide', 'nimue:portal', 'storage']
    for (const name of names) window.addEventListener(name, close)
    document.addEventListener('visibilitychange', close)
    return () => {
      request.current?.abort()
      for (const name of names) window.removeEventListener(name, close)
      document.removeEventListener('visibilitychange', close)
    }
  }, [])
  async function load() {
    close()
    const c = new AbortController()
    request.current = c
    say('Checking delivery…')
    try {
      const jwt = token?.()
      if (token && (!jwt || !/^https:\/\/([a-z0-9-]+\.)?spacesangels\.com$/.test(origin)))
        throw Error()
      const query = new URLSearchParams({ view: 'primer', space, channel })
      const res = await fetch(origin + '/api/fulfillment-ops/pod/status?' + query, {
        cache: 'no-store',
        redirect: 'error',
        signal: c.signal,
        credentials: token ? 'omit' : 'same-origin',
        headers: jwt ? { Authorization: 'JWT ' + jwt } : {},
      })
      if (!res.ok) throw Error()
      const card = decodeCard(await res.json())
      if (c.signal.aborted || document.hidden || jwt !== token?.()) return
      set(card.items)
      say(card.items.length ? '' : 'No drafts with verified US rates on this page.')
    } catch {
      if (!c.signal.aborted)
        say('Check your manager access and Printify connection, then try again.')
    }
  }
  const active = items?.[index]
  return (
    <section
      aria-label="Delivery price preview"
      style={{
        background: '#0d202a',
        color: '#def5f3',
        padding: '8px 14px',
        fontSize: 14,
        lineHeight: 1.5,
        borderTop: '1px solid #49736d',
        maxHeight: '44vh',
        overflowY: 'auto',
        flexShrink: 0,
      }}
    >
      <div
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}
      >
        <button
          type="button"
          style={{ ...field, color: '#96ebd9', cursor: 'pointer' }}
          onClick={load}
          disabled={status === 'Checking delivery…'}
        >
          {active ? 'Refresh rates' : 'Try a different price'}
        </button>
        {(items || status) && (
          <button type="button" style={field} onClick={close}>
            Close
          </button>
        )}
      </div>
      <div role="status">{status}</div>
      {active && (
        <>
          <select
            style={{ ...field, width: '100%', marginTop: 8 }}
            aria-label="Printify draft"
            value={index}
            onChange={(e) => select(Number(e.target.value))}
          >
            {items?.map((item, i) => (
              <option key={i} value={i}>
                {item.title}
              </option>
            ))}
          </select>
          <Estimate key={index} item={active} />
        </>
      )}
    </section>
  )
}
