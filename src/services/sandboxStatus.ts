// Dedicated test credentials only. Never use the production config resolver or provider fallback.
export async function sandboxStatus(env: Record<string, string | undefined> = process.env) {
  const token = env.SQUARE_SANDBOX_ACCESS_TOKEN?.trim()
  const id = env.SQUARE_SANDBOX_LOCATION_ID?.trim()
  if (!token || !id) return 'Sandbox credentials missing'
  if (token === env.SQUARE_ACCESS_TOKEN?.trim() || id === env.SQUARE_LOCATION_ID?.trim())
    return 'Isolation check failed'
  try {
    const res = await fetch(
      'https://connect.squareupsandbox.com/v2/locations/' + encodeURIComponent(id),
      {
        method: 'GET',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(4500),
        headers: { Authorization: 'Bearer ' + token },
      },
    )
    if (!res.ok) return 'Sandbox location unavailable'
    const site = (await res.json()).location
    return site?.id === id &&
      site.status === 'ACTIVE' &&
      site.capabilities?.includes('CREDIT_CARD_PROCESSING')
      ? 'Sandbox card location verified'
      : 'Sandbox capability unconfirmed'
  } catch {
    return 'Sandbox unreachable'
  }
}
