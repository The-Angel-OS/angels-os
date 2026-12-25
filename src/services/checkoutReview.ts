import type { Payload } from 'payload'
import { getConnectedPODCredentials } from '@/lib/fulfillment/config'
import { readOrderRefs, fetchPrintifyShippingRates } from '@/lib/fulfillment/providers/printify'
import { pool } from './guardianTurn'
import type { Saved } from './supplierQuotes'
export const reconcileSQL = `with lines as (
 select o.id,f.fulfillment_status::text state,f.tracking_number tracking,
 f.selected_configuration->>'providerOrderId' supplier,f.selected_configuration->>'printShop' shop
 from orders o join orders_fulfillment f on f._parent_id=o.id
 where o.tenant_id=$1 and f.selected_configuration->>'podProvider'='printify'
 and o.created_at >= now()-interval '90 days'
)
select count(*)::int total,count(*) filter(where nullif(supplier,'') is null or nullif(shop,'') is null)::int unlinked,
count(*) filter(where state in ('shipped','delivered') and nullif(tracking,'') is null)::int untracked,
(select count(*)::int from (select shop,supplier from lines where supplier<>'' and shop<>'' group by shop,supplier having count(distinct id)>1) d) conflicts from lines`
export const destinations = {
  dc: { address1: '1600 Pennsylvania Ave NW', city: 'Washington', stateCode: 'DC', zip: '20500' },
  ny: { address1: '476 5th Ave', city: 'New York', stateCode: 'NY', zip: '10018' },
}
export function destination(v: unknown) {
  return v === 'dc' || v === 'ny' ? v : null
}
export async function sampleRates(
  payload: Payload,
  site: number,
  id: number,
  code: keyof typeof destinations,
) {
  const account = await getConnectedPODCredentials(payload, site, 'printify')
  if (account?.provider !== 'printify' || !account.shopId || !account.apiToken) return null
  const { rows } = await pool(payload).query(
    "select configurator_options->'pod' pod from products where tenant_id=$1 and id=$2 and _status='draft' and deleted_at is null and configurator_options->'pod'->>'provider'='printify'",
    [site, id],
  )
  const pod: Saved['pod'] | undefined = rows[0]?.pod
  if (
    !pod ||
    String(pod.account) !== String(account.shopId) ||
    !pod.externalProductId ||
    pod.variants?.length !== 1 ||
    !pod.variants[0].externalVariantId
  )
    return null
  const rates = await fetchPrintifyShippingRates(
    account.apiToken,
    String(account.shopId),
    {
      name: 'Sandbox Example',
      email: 'test@example.com',
      countryCode: 'US',
      ...destinations[code],
    },
    [
      {
        externalProductId: pod.externalProductId,
        externalVariantId: pod.variants[0].externalVariantId,
        quantity: 1,
      },
    ],
    undefined,
    true,
  )
  return deliveryOptions(rates)
}

const names = {
  economy: 'Economy',
  standard: 'Standard',
  priority: 'Priority',
  express: 'Express',
  printify_express: 'Printify Express',
}
export function deliveryOptions(rates: { id: string; currency: string; rateCents: number }[]) {
  return rates
    .filter(
      (r) =>
        Object.hasOwn(names, r.id) &&
        r.currency === 'USD' &&
        Number.isSafeInteger(r.rateCents) &&
        r.rateCents >= 0 &&
        r.rateCents <= 999999,
    )
    .map((r) => ({ id: r.id, label: names[r.id as keyof typeof names], cents: r.rateCents }))
    .sort((a, b) => a.cents - b.cents)
}

export async function quoteDestination(
  payload: Payload,
  site: number,
  id: number,
  code: keyof typeof destinations,
) {
  return (
    (await sampleRates(payload, site, id, code))?.find((r) => r.id === 'standard')?.cents ?? null
  )
}

export function reconcileRefs(
  local: { supplier: string; state: string }[],
  remote: { id: string; status: string }[],
) {
  const ids = new Map(remote.filter((r) => r.id).map((r) => [r.id, r.status]))
  const matches = local.filter((r) => ids.has(r.supplier))
  const conflicts = matches.filter((r) => {
    const status = ids.get(r.supplier)
    return (
      ((status === 'canceled' || status === 'cancelled') &&
        ['delivered', 'shipped'].includes(r.state)) ||
      (status === 'fulfilled' && ['cancelled', 'canceled'].includes(r.state))
    )
  })
  return {
    matched: matches.length,
    outside: local.length - matches.length,
    conflicts: conflicts.length,
  }
}
export async function compareRemote(payload: Payload, site: number) {
  const account = await getConnectedPODCredentials(payload, site, 'printify')
  if (account?.provider !== 'printify' || !account.apiToken || !account.shopId)
    return 'Connect a Printify shop first.'
  const shop = String(account.shopId)
  const local = await pool(payload).query(
    `select f.selected_configuration->>'providerOrderId' supplier,f.fulfillment_status::text state
 from orders o join orders_fulfillment f on f._parent_id=o.id
 where o.tenant_id=$1 and o.created_at>=now()-interval '90 days'
 and f.selected_configuration->>'podProvider'='printify' and f.selected_configuration->>'printShop'=$2
 and nullif(f.selected_configuration->>'providerOrderId','') is not null`,
    [site, shop],
  )
  const remote = await readOrderRefs(account.apiToken, shop)
  const result = reconcileRefs(local.rows, remote.refs)
  const linked = new Set(local.rows.map((row) => row.supplier))
  const unlinked = new Set(remote.refs.filter((r) => r.id && !linked.has(r.id)).map((r) => r.id))
    .size
  return (
    'Printify · ' +
    remote.refs.length +
    ' supplier orders checked' +
    (remote.partial ? ' (first page only)' : '') +
    ' · ' +
    result.matched +
    ' local lines matched · ' +
    result.outside +
    ' outside returned orders · ' +
    result.conflicts +
    ' cancellation conflicts · ' +
    unlinked +
    ' supplier references without a local match in 90 days. No changes.'
  )
}
