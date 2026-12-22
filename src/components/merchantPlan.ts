export type Policy = { target: number; fixed: number; rate: number; reserve: number }
export function validPolicy(p: unknown): p is Policy {
  const v = p as Policy
  return (
    !!v &&
    [v.target, v.fixed, v.rate, v.reserve].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 999999,
    ) &&
    v.rate < 10000
  )
}
export function priceCheck(p: Policy, cost: number, shipping: number, price: number) {
  if (
    !validPolicy(p) ||
    ![cost, shipping, price].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 99999999)
  )
    return null
  const net = (n: number) =>
    n - cost - shipping - p.fixed - p.reserve - Math.round((n * p.rate) / 10000)
  let low = 1,
    high = 99999999
  if (net(high) < p.target) return null
  while (low < high) {
    const mid = Math.floor((low + high) / 2)
    if (net(mid) >= p.target) high = mid
    else low = mid + 1
  }
  return { floor: low, left: net(price), meets: net(price) >= p.target }
}
export function merchantIntent(raw: string) {
  if (
    /^(?:check (?:my )?(?:shop|printify)|diagnose (?:my )?(?:shop|shipping)|show (?:my )?shipping preferences)[?!.]?$/i.test(
      raw.trim(),
    )
  )
    return { kind: 'view' }
  const text = raw.trim().replace(/[?!.]$/, '')
  if (/^(?:propose (?:draft )?prices|compare (?:printify )?shipping)$/i.test(text))
    return { kind: 'view' }
  if (/^show (?:my )?(?:merchant desk|pricing policy|product drafts|media categories)$/i.test(text))
    return { kind: 'view' }
  const cat = /^set category #?([1-9]\d{0,8}) to (posts|products|media|shared)$/i.exec(text)
  if (cat) return { kind: 'scope', id: Number(cat[1]), value: cat[2].toLowerCase() }
  const media = /^label media #?([1-9]\d{0,8}) (?:with )?category #?([1-9]\d{0,8})$/i.exec(text)
  if (media) return { kind: 'label', id: Number(media[1]), value: media[2] }
  const quote = /^preview product #?([1-9]\d{0,8}) at \$?(\d{1,5}(?:\.\d\d?)?)$/i.exec(text)
  if (quote && Number(quote[2]) > 0)
    return { kind: 'preview', id: Number(quote[1]), amount: Math.round(Number(quote[2]) * 100) }
  return null
}

// Local rehearsal only. Apply the percentage fee to the full buyer total once.
export function previewFreight(
  policy: Policy,
  cost: number,
  price: number,
  freight: number,
  cap: number | null,
) {
  if (![price, freight, cap ?? 0].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 99999999))
    return null
  const seller = cap === null ? freight : Math.min(cap, freight)
  const buyer = freight - seller
  const total = price + buyer
  const check = priceCheck(policy, cost, freight, total)
  return check && { seller, buyer, total, left: check.left, meets: check.meets }
}

export type ShippingPreference = { mode: 'included' | 'buyer' | 'split'; limit: number }
export function shippingPreference(value: unknown): ShippingPreference | undefined {
  if (!value || typeof value !== 'object') return
  const { mode, limit } = value as ShippingPreference
  if (mode === 'included' || mode === 'buyer') return { mode, limit: 0 }
  if (mode === 'split' && Number.isSafeInteger(limit) && limit >= 0 && limit <= 9999999)
    return { mode, limit }
}
