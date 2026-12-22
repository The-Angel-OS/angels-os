import { shopActivity } from '@/services/shopActivity'
import { FeedbackCheck } from './FeedbackCheck'
import { nextCheck } from '@/services/nextCheck'
import { summary } from '@/services/engagement'
import type { Payload } from 'payload'
import Link from 'next/link'
export async function CommerceBrief({
  payload,
  site,
  full = false,
}: {
  payload: Payload
  site: number
  full?: boolean
}) {
  const { traffic: t, orders, edge, metrics } = await summary(payload, site)
  const action = nextCheck(metrics)
  return (
    <div className="my-4 space-y-2 rounded-xl border p-4 text-sm">
      <h3 className="font-semibold">This portal · last seven days</h3>
      <p>
        {t
          ? t.recent +
            ' requests · ' +
            (t.recent - t.prior >= 0 ? '+' : '') +
            (t.recent - t.prior) +
            ' vs prior week'
          : 'Traffic unavailable'}{' '}
        · {orders ?? '—'} order records
      </p>
      <p>
        {edge && Number(edge.reports)
          ? edge.blocked +
            ' blocks · ' +
            edge.challenged +
            ' challenges' +
            (edge.partial ? ' · partial' : '')
          : 'No recent Cloudflare reports confirmed'}{' '}
        · last 24 hours
      </p>
      <p>{metrics ? action : 'Optional feedback unavailable.'}</p>
      {!full && (
        <p>
          <Link className="underline" href="/dashboard/products#supplier-check">
            Can we cover shipping? Check delivered costs
          </Link>
        </p>
      )}
      {!full ? (
        <Link className="underline" href="/dashboard/admin/site-log">
          Inspect journeys and feedback
        </Link>
      ) : (
        <>
          <FeedbackCheck />
          <h4 className="font-semibold">Product views to checkout · seven UTC dates</h4>
          {metrics?.length ? (
            (['direct', 'sign'] as const).map((source) => {
              const m = shopActivity(metrics, source)
              return (
                <p key={source}>
                  {source === 'direct' ? 'Direct' : 'Street Sign'} · {m.views} product views →{' '}
                  {m.adds} cart adds → {m.starts} checkout starts ·{' '}
                  {m.per100 === null ? 'No view baseline' : m.per100 + ' starts per 100 views'}
                </p>
              )
            })
          ) : (
            <p>No optional activity recorded.</p>
          )}
          <p>
            Consented events only. Counts can include repeat visits and skips. They do not identify
            individual buyers or prove a purchase.
          </p>
          <h4 className="font-semibold">Optional feedback · seven UTC dates</h4>
          <p>
            Events after a Street Sign click in the same tab for 30 minutes are grouped under Sign.
            Other events are grouped under Direct. Exits count page hides including reloads. Time
            and scroll are averages. These counts cannot establish sales or unique readers.
          </p>
          {metrics?.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left [&_td]:p-2">
                <thead>
                  <tr>
                    {['Category', 'Source', 'Events', 'Visible', 'Scroll', 'Exits'].map((v) => (
                      <th key={v}>{v}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {metrics.map((m) => {
                    const page = !['basket', 'handoff', 'sign'].includes(m.kind)
                    return (
                      <tr key={m.kind + m.source}>
                        <td>
                          {(
                            {
                              basket: 'Cart add',
                              handoff: 'Checkout start',
                              sign: 'Sign click',
                            } as Record<string, string>
                          )[String(m.kind)] || m.kind}
                        </td>
                        <td>{m.source === 'sign' ? 'Sign' : 'Direct'}</td>
                        <td>{m.hits}</td>
                        <td>{page ? m.seconds + 's' : '—'}</td>
                        <td>{page ? m.depth + '%' : '—'}</td>
                        <td>{page ? m.exits : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p>No measurements to display.</p>
          )}
        </>
      )}
    </div>
  )
}
