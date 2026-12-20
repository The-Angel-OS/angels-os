import type { CheckoutIntentRecord, DecryptedSquareCredentials, PaymentEnvironment } from './types'

export function requireSeller(
  provider: string,
  credentials: DecryptedSquareCredentials | null | undefined,
  environment: PaymentEnvironment,
  intent?: CheckoutIntentRecord,
) {
  if (provider !== 'square' || !credentials?.merchantId?.trim() || !credentials.locationId?.trim()
    || !credentials.accessToken?.trim() || credentials.environment !== environment
    || (credentials.expiresAt && !(Date.parse(credentials.expiresAt) > Date.now()))
    || (intent && (intent.connectedMerchantId !== credentials.merchantId ||
      intent.connectedLocationId !== credentials.locationId || intent.environment !== environment))) {
    throw new Error('Direct checkout requires the original verified Square seller and location. Check payment settings.')
  }
}

export function cartSeller(items: { product?: unknown }[], cartTenant: unknown) {
  const id = (value: unknown) => Number(typeof value === 'object' && value ? (value as {id?:unknown}).id : value)
  const sellers = new Set(items.map(({product}) => id((product as {tenant?:unknown} | null)?.tenant)))
  const [seller] = sellers
  if (sellers.size !== 1 || !Number.isSafeInteger(seller) || seller <= 0 ||
    (cartTenant != null && id(cartTenant) !== seller)) return null
  return seller
}
