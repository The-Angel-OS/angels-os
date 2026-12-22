import { sandboxStatus } from './sandboxStatus'
import { rehearsal } from './commerceRehearsal'

// Only a dedicated sandbox account and Square's test nonce. No live fulfillment adapters.
export async function sandboxCycle(
  key: string,
  env: Record<string, string | undefined> = process.env,
) {
  if (!/^[a-zA-Z0-9-]{8,32}$/.test(key))
    throw Error('Supply a unique run ID. Reuse it for retries.')
  const checks = rehearsal()
  if (checks.some((c) => !c.pass)) throw Error('Fixture checks failed')
  const status = await sandboxStatus(env)
  if (status !== 'Sandbox card location verified')
    return { status, fixtures: checks.length, providerVerified: false }
  const request = async (path: string, body?: unknown) => {
    const res = await fetch('https://connect.squareupsandbox.com/v2/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        authorization: 'Bearer ' + env.SQUARE_SANDBOX_ACCESS_TOKEN!.trim(),
        'content-type': 'application/json',
      },
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) throw Error('Sandbox HTTP ' + res.status + '. Retry with the same run ID.')
    return res.json()
  }
  const amount_money = { currency: 'USD', amount: 2500 }
  const location_id = env.SQUARE_SANDBOX_LOCATION_ID!.trim()
  const { payment } = await request('payments', {
    source_id: 'cnon:card-nonce-ok',
    idempotency_key: key + '-pay',
    amount_money,
    location_id,
    reference_id: key,
    autocomplete: true,
  })
  if (
    !payment?.id ||
    payment.status !== 'COMPLETED' ||
    payment.location_id !== location_id ||
    payment.amount_money?.amount !== 2500 ||
    payment.amount_money?.currency !== 'USD' ||
    payment.reference_id !== key
  )
    throw Error('Sandbox payment mismatch')
  const { refund } = await request('refunds', {
    idempotency_key: key + '-refund',
    payment_id: payment.id,
    amount_money,
    reason: 'Guardian sandbox rehearsal',
  })
  if (!refund?.id) throw Error('Missing sandbox refund')
  const verified = (await request('refunds/' + encodeURIComponent(refund.id))).refund
  if (
    verified?.payment_id !== payment.id ||
    verified.amount_money?.amount !== 2500 ||
    verified.amount_money?.currency !== 'USD'
  )
    throw Error('Sandbox refund mismatch')
  return {
    status: 'Sandbox refund ' + verified.status,
    providerVerified: verified.status === 'COMPLETED',
    fixtures: checks.length,
  }
}
