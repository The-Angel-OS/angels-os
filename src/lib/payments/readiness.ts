import type { Payload } from 'payload'
import { membershipMode } from '@/lib/payments/membershipMode'
import { getConnectedSquareCredentials, getPlatformSquareEnv } from './config'
import { squareBaseUrl } from './providers/square'

export async function membershipReadiness(payload: Payload, tenantId: string | number, platformAdmin: boolean) {
  const independent = await membershipMode(payload, tenantId) === 'connect'
  const route = independent ? 'Portal Square account' : 'Platform account'
  if (!independent && !platformAdmin) return route + ' · Deposit details are private to the platform.'
  const platform = getPlatformSquareEnv()
  const seller = independent ? await getConnectedSquareCredentials(payload, tenantId) : platform
  if (!seller?.accessToken || !seller.locationId || seller.environment !== platform.environment)
    return route + ' · Check the Square connection and location before selling.'
  const read = async (path: string) => {
    try {
      const r = await fetch(squareBaseUrl(seller.environment) + '/v2/' + path, {
        cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(4000),
        headers: { Authorization: 'Bearer ' + seller.accessToken },
      })
      return r.ok ? await r.json() : null
    } catch { return null }
  }
  const location = encodeURIComponent(seller.locationId)
  const [site, banks, payouts] = await Promise.all([
    read('locations/' + location),
    read('bank-accounts?location_id=' + location),
    read('payouts?limit=1&location_id=' + location),
  ])
  const cards = site?.location?.status === 'ACTIVE' && site.location.capabilities?.includes('CREDIT_CARD_PROCESSING')
  const bank = banks?.bank_accounts?.some((b: {status:string}) => b.status === 'VERIFIED')
  const status = payouts?.payouts?.[0]?.status
  return [route, seller.environment, cards ? 'Cards enabled' : 'Cards unverified',
    bank ? 'Verified bank' : 'Bank unverified',
    status ? 'Recent payout ' + status : payouts ? 'No recent payout found' : 'Payouts unavailable',
  ].join(' · ')
}
