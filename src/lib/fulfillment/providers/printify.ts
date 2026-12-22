/**
 * Printify Provider Adapter (Secondary Model A Creator-Owned Account)
 *
 * Implements the parallel creator-owned POD contract for Printify API v1:
 *   - Connection & shop discovery (`/v1/shops.json`)
 *   - Product catalog sync (`/v1/shops/{shopId}/products.json`)
 *   - Live shipping estimation (`/v1/shops/{shopId}/orders/shipping.json`)
 *   - Order dispatch (`/v1/shops/{shopId}/orders.json`)
 *   - HMAC-SHA256 `x-pfy-signature` webhook verification & event normalization
 */
import crypto from 'node:crypto'
import type {
  PODNormalizedWebhookEvent,
  PODOrderSubmitRequest,
  PODOrderSubmitResult,
  PODRecipientAddress,
  PODShippingRateOption,
  PODShippingRateRequestItem,
  PODSyncProduct,
} from '../types'

const PRINTIFY_API_BASE = 'https://api.printify.com/v1'

async function printifyFetch<T = Record<string, unknown>>(
  apiToken: string,
  path: string,
  opts: { method?: string; body?: unknown } = {},
): Promise<{ ok: boolean; status: number; data: T; errorText?: string }> {
  const res = await fetch(`${PRINTIFY_API_BASE}${path}`, {
    method: opts.method || 'GET',
    cache:'no-store', redirect:'error',
    headers: {
      Authorization: `Bearer ${apiToken}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
    signal: AbortSignal.timeout(15_000),
  })
  const text = await res.text()
  let parsed = {} as T
  try {
    parsed = (text ? JSON.parse(text) : {}) as T
  } catch {
    parsed = {} as T
  }
  if (!res.ok) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const msg = (parsed as any)?.message || (parsed as any)?.error || text.slice(0, 240)
    return {
      ok: false,
      status: res.status,
      data: parsed,
      errorText: typeof msg === 'string' && msg ? msg : `Printify HTTP ${res.status}`,
    }
  }
  return { ok: true, status: res.status, data: parsed }
}

export async function verifyPrintifyConnection(
  apiToken: string,
  preferredShopId?: string,
): Promise<{
  ok: boolean
  shopId?: string
  shopTitle?: string
  salesChannel?: string
  error?: string
}> {
  const res = await printifyFetch<
    Array<{ id?: number | string; title?: string; sales_channel?: string }>
  >(apiToken, '/shops.json')

  if (!res.ok) {
    return { ok: false, error: res.errorText || 'Printify authentication failed' }
  }

  const shops = Array.isArray(res.data) ? res.data : []
  if (shops.length === 0) {
    return { ok: false, error: 'No Printify shops found on this account.' }
  }

  const chosen = preferredShopId ? shops.find(s => String(s.id)===preferredShopId) : shops.length===1 ? shops[0] : undefined
  if(chosen?.id==null) return {ok:false,error:preferredShopId?'This shop ID was not found. Select a shop on this account.':'Multiple shops found. Enter the ID for this portal. '+shops.map(s=>s.title+' (#'+s.id+')').join(', ')}

  return {
    ok: true,
    shopId: String(chosen.id),
    shopTitle: chosen.title || `Printify Shop #${chosen.id}`,
    salesChannel: chosen.sales_channel,
  }
}

export async function fetchCatalogShipping(token:string,blueprint:number,provider:number):Promise<unknown>{
  if(![blueprint,provider].every(n=>Number.isSafeInteger(n)&&n>0))return null
  const res=await fetch(PRINTIFY_API_BASE+'/catalog/blueprints/'+blueprint+'/print_providers/'+provider+'/shipping.json',{
    method:'GET',headers:{Authorization:'Bearer '+token,'User-Agent':'AngelOS/1'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)
  })
  return res.ok?await res.json():null
}

export async function fetchPrintifyProducts(
  apiToken: string,
  shopId: string,
  limit = 40,
  page = 1,
): Promise<PODSyncProduct[]> {
  const res = await printifyFetch<{
    data?: Array<{
      id?: string
      title?: string
      blueprint_id?: number
      print_provider_id?: number
      images?: Array<{ src?: string; is_default?: boolean }>
      variants?: Array<{
        id?: number
        sku?: string
        title?: string
        cost?: number
        price?: number
        is_enabled?: boolean
        is_available?: boolean
      }>
    }>
  }>(apiToken, `/shops/${encodeURIComponent(shopId)}/products.json?limit=${Math.min(Math.max(limit, 1), 50)}&page=${page}`)

  if (!res.ok) {
    throw new Error(`Printify catalog fetch failed: ${res.errorText}`)
  }

  const docs = Array.isArray(res.data?.data) ? res.data.data : []
  return docs
    .filter((p) => Boolean(p?.id))
    .map((p) => {
      const defImg = p.images?.find((img) => img.is_default)?.src || p.images?.[0]?.src
      const enabledVariants = (p.variants || []).filter((v) => v.is_enabled !== false)
      return {
        provider: 'printify' as const,
        blueprintId:p.blueprint_id, printProviderId:p.print_provider_id,
        externalProductId: String(p.id),
        title: p.title || `Printify Product ${p.id}`,
        thumbnailUrl: defImg,
        variants: enabledVariants.map((v) => ({
          externalVariantId: String(v.id || ''),
          sku: v.sku,
          name: v.title || 'Variant',
          ...(Number.isSafeInteger(v.cost) && Number(v.cost)>0 ? { costCents: v.cost } : {}),
          retailPriceCents: Number(v.price || 0),
          currency: 'USD',
          inStock: v.is_available === true && v.is_enabled === true,
        })),
      }
    })
}

export async function fetchPrintifyShippingRates(
  apiToken: string,
  shopId: string,
  recipient: PODRecipientAddress,
  items: PODShippingRateRequestItem[],
  productIdMap?: Record<string, string>,
  preview = false,
): Promise<PODShippingRateOption[]> {
  if (!items.length) return []
  const lineItems = items.map(i => ({
    product_id: i.externalProductId || (i.externalVariantId ? productIdMap?.[i.externalVariantId] : undefined),
    variant_id: Number(i.variantId || i.externalVariantId),
    quantity: i.quantity,
  }))
  if (lineItems.some(i => !i.product_id || !Number.isSafeInteger(i.variant_id) || i.variant_id <= 0 ||
    !Number.isSafeInteger(i.quantity) || i.quantity <= 0)) throw Error('Incomplete Printify shipping line')

  if (lineItems.length === 0) return []

  const nameParts = recipient.name.trim().split(/\s+/)
  const firstName = nameParts[0] || 'Customer'
  const lastName = nameParts.slice(1).join(' ') || 'Customer'

  const res = await printifyFetch<{
    standard?: number
    express?: number
    priority?: number
    economy?: number
    printify_express?: number
  }>(apiToken, `/shops/${encodeURIComponent(shopId)}/orders/shipping.json`, {
    method: 'POST',
    body: {
      line_items: lineItems,
      address_to: {
        first_name: firstName,
        last_name: lastName,
        email: recipient.email,
        ...(preview ? {phone:'+12025550123'} : {}),
        country: recipient.countryCode || 'US',
        region: recipient.stateCode || '',
        address1: recipient.address1,
        city: recipient.city,
        zip: recipient.zip,
      },
    },
  })

  if (!res.ok) {
    throw new Error(`Printify shipping rate lookup failed: ${res.errorText}`)
  }

  const options: PODShippingRateOption[] = []
  if (typeof res.data?.standard === 'number') {
    options.push({
      id: 'standard',
      name: 'Printify Standard Shipping',
      rateCents: res.data.standard,
      currency: 'USD',
    })
  }
  if (typeof res.data?.express === 'number') {
    options.push({
      id: 'express',
      name: 'Printify Express Shipping',
      rateCents: res.data.express,
      currency: 'USD',
    })
  }
  if(preview){
    for(const id of ['economy','priority','printify_express'] as const){
      const cost=res.data?.[id]
      if(typeof cost==='number') options.push({id,name:id,rateCents:cost,currency:'USD'})
    }
  }
  return options
}

// Read only one page, return references and status only. Never log the supplier response.
export async function readOrderRefs(token:string,shop:string){
 const result=await printifyFetch<{data?:{id?:string;status?:string}[],last_page?:number,total?:number}>(token,'/shops/'+encodeURIComponent(shop)+'/orders.json?limit=50&page=1')
 if(!result.ok||!Array.isArray(result.data?.data))throw Error('Order reading unavailable')
 return {refs:result.data.data.map(o=>({id:String(o.id||''),status:String(o.status||'')})),partial:Number(result.data.last_page)>1||Number(result.data.total)>result.data.data.length}
}
export async function submitPrintifyOrder(
  apiToken: string,
  shopId: string,
  req: PODOrderSubmitRequest,
  externalProductId?: string,
): Promise<PODOrderSubmitResult> {
  const nameParts = req.recipient.name.trim().split(/\s+/)
  const firstName = nameParts[0] || 'Customer'
  const lastName = nameParts.slice(1).join(' ') || 'Customer'

  if(!req.items.length || req.items.some(item=>!(item.externalProductId || externalProductId) ||
    !Number.isSafeInteger(Number(item.variantId || item.externalVariantId)) || Number(item.variantId || item.externalVariantId)<=0))
    throw Error('Printify requires an exact product and variant on every line')
  if (!shopId || process.env.PRINTIFY_ORDER_SHOP_ID !== String(shopId)) {
    throw Error('Printify is read-only. Supplier order submission is disabled.')
  }
  const res = await printifyFetch<{ id?: string; status?: string }>(
    apiToken,
    `/shops/${encodeURIComponent(shopId)}/orders.json`,
    {
      method: 'POST',
      body: {
        external_id: req.externalOrderId,
        label: `Angel OS ${req.externalOrderId}`,
        line_items: req.items.map((item) => ({
          product_id: item.externalProductId || externalProductId,
          variant_id: item.variantId || Number(item.externalVariantId || 0),
          quantity: Math.max(1, Number(item.quantity) || 1),
        })),
        shipping_method: 1,
        send_shipping_notification: true,
        address_to: {
          first_name: firstName,
          last_name: lastName,
          email: req.recipient.email,
          phone: req.recipient.phone,
          country: req.recipient.countryCode || 'US',
          region: req.recipient.stateCode || '',
          address1: req.recipient.address1,
          address2: req.recipient.address2 || '',
          city: req.recipient.city,
          zip: req.recipient.zip,
        },
      },
    },
  )

  if (!res.ok || !res.data?.id) {
    return {
      ok: false,
      provider: 'printify',
      externalOrderId: req.externalOrderId,
      status: 'failed',
      autoConfirmed: false,
      error: res.errorText || 'Printify order submission failed',
      raw: res.data,
    }
  }

  return {
    ok: true,
    provider: 'printify',
    externalOrderId: req.externalOrderId,
    providerOrderId: res.data?.id,
    status: 'pending',
    autoConfirmed: false,
    raw: res.data,
  }
}

export function verifyPrintifyWebhookSignature(opts: {
  rawBody: string
  signatureHeader?: string | null
  expectedSecret?: string
}): boolean {
  if (!opts.expectedSecret) return false
  const sig = (opts.signatureHeader || '').trim().replace(/^sha256=/i, '')
  if (!sig) return false
  const digest = crypto
    .createHmac('sha256', opts.expectedSecret)
    .update(opts.rawBody)
    .digest('hex')
  const a = Uint8Array.from(Buffer.from(sig))
  const b = Uint8Array.from(Buffer.from(digest))
  if (a.length !== b.length) return false
  return crypto.timingSafeEqual(a, b)
}

export function parsePrintifyWebhookEvent(rawBody: string): PODNormalizedWebhookEvent | null {
  try {
    const body = JSON.parse(rawBody) as {
      type?: string
      resource?: {
        id?: string
        data?: {
          shop_id?: number
          skus?: string[]
          external_id?: string
          carrier?: { code?: string; tracking_number?: string; tracking_url?: string }
          shipped_at?: string
        }
      }
    }
    const eventType = String(body.type || '')
    const resData = body.resource?.data
    let status: PODNormalizedWebhookEvent['status']
    if (eventType === 'order:shipment:delivered' || eventType === 'order:delivered') status = 'delivered'
    else if (eventType === 'order:shipment:created' || eventType === 'order:shipped') status = 'shipped'
    else if (eventType === 'order:sent-to-production') status = 'in_production'
    else if (eventType === 'order:canceled' || eventType === 'order:cancelled') status = 'cancelled'
    else return null

    return {
      provider: 'printify',
      eventType,
      shopId: String(resData?.shop_id ?? ''),
      skus: Array.isArray(resData?.skus) ? resData.skus.map(String) : [],
      externalOrderId: resData?.external_id,
      providerOrderId: body.resource?.id,
      status,
      carrier: resData?.carrier?.code,
      trackingNumber: resData?.carrier?.tracking_number,
      trackingUrl: resData?.carrier?.tracking_url,
      shippedAt: resData?.shipped_at,
    }
  } catch {
    return null
  }
}
