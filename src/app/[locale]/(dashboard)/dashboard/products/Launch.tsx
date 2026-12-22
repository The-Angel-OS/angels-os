import { pool } from '@/services/guardianTurn'
import { draftsQuery } from '@/services/offerDrafts'
import { getBillingMode } from '@/utilities/billingMode'
import { getTenantPODSettings } from '@/lib/fulfillment/config'
import { getConnectedSquareCredentials, getPlatformSquareEnv } from '@/lib/payments/config'
import { listings } from '@/services/storeShelf'
import type { Payload } from 'payload'
import Link from 'next/link'
export async function Launch({ payload, site }: { payload: Payload; site: number }) {
  const db = pool(payload)
  const [mode, pod, drafts, live, rows] = await Promise.all([
    getBillingMode(payload, site).catch(() => null),
    getTenantPODSettings(payload, site).catch(() => null),
    db
      .query(draftsQuery, [site])
      .then((r) => r.rows)
      .catch(() => null),
    listings(payload, site).catch(() => null),
    db
      .query(
        `select title,price_in_u_s_d cents,configurator_options->'pod' as pod from products where tenant_id=$1 and deleted_at is null and _status='draft' and configurator_options->'pod'->>'provider'='printify' order by updated_at desc limit 20`,
        [site],
      )
      .then((r) => r.rows)
      .catch(() => null),
  ])
  const platform = getPlatformSquareEnv()
  const account =
    mode === 'connect'
      ? await getConnectedSquareCredentials(payload, site).catch(() => null)
      : mode
        ? platform
        : null
  const square =
    account?.accessToken && account.locationId && account.environment === platform.environment
  return (
    <details open className="mb-5 rounded-xl border p-4 text-sm" id="launch">
      <summary className="cursor-pointer font-semibold">First sale · from idea to review</summary>
      <ol className="my-3 list-decimal space-y-3 pl-5">
        <li>
          <b>Confirm who gets paid.</b>{' '}
          {mode === 'connect' ? 'Portal account' : mode ? 'Platform account' : 'Account unknown'} ·{' '}
          {square
            ? 'Square settings present (' + platform.environment + ')'
            : 'Check Square connection and location'}
          . Configuration alone cannot confirm settlement.
        </li>
        <li>
          <b>Choose a source.</b>{' '}
          {pod?.printify?.connected
            ? 'Printify linked · read-only access'
            : pod?.printful?.connected
              ? 'Printful linked'
              : 'Use an original listing or connect a supplier below'}
          . Check the sample, cost, tracking and return terms.
        </li>
        <li>
          <b>Prepare a draft.</b> In a private Leo conversation, confirm the product name, USD price
          and short campaign copy. Ask for a paired product and campaign draft. For supplier items,
          use the existing imported listing.
        </li>
        <li>
          <b>Review before opening.</b>{' '}
          {live ? live.length + ' eligible listings in the latest 60' : 'Catalog unavailable'}.
          Rehearse checkout in{' '}
          <a className="underline" href="#bench">
            Creator commerce
          </a>
          . Use{' '}
          <Link className="underline" href="/dashboard/campaigns">
            Campaigns
          </Link>{' '}
          to preview eligible offers. Saving a paused change can stop an existing placement.
        </li>
      </ol>
      <h3 className="font-semibold">Printify drafts · last imported values</h3>
      {rows?.length ? (
        rows.map((r, i) => {
          const v = r.pod?.variants?.[0]
          const mapped =
            r.pod?.externalProductId &&
            v?.externalVariantId &&
            v?.inStock === true &&
            Number(r.cents) === Number(v?.retailPriceCents)
          return (
            <p className="my-2" key={i}>
              {r.title} · {mapped ? 'Variant and price match saved data' : 'Recheck mapping'} ·{' '}
              {v?.costCents
                ? 'Saved unit cost $' + (v.costCents / 100).toFixed(2)
                : 'Check private supplier cost'}
            </p>
          )
        })
      ) : (
        <p>{rows ? 'No Printify drafts here.' : 'Supplier records unavailable.'}</p>
      )}
      <h3 className="mt-3 font-semibold">Campaign proposals · awaiting review</h3>
      {drafts?.length ? (
        drafts.map((p) => (
          <article key={p.id} className="my-2 rounded border p-3">
            <strong>{p.headline}</strong>
            <p>{p.copy}</p>
            <small>
              Product #{p.id} · {p.status} · no automatic placement
            </small>
          </article>
        ))
      ) : (
        <p>{drafts ? 'No proposals saved yet.' : 'Proposal history unavailable.'}</p>
      )}
    </details>
  )
}
