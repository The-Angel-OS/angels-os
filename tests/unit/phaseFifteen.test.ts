import { afterEach, expect, it, vi } from 'vitest'
import { fetchPrintifyShippingRates, parsePrintifyWebhookEvent, submitPrintifyOrder } from '../../src/lib/fulfillment/providers/printify'
import { choices } from '../../src/lib/fulfillment/catalog'

const recipient = { name:'Test Customer', address1:'1 Example St', city:'Tampa', stateCode:'FL', countryCode:'US', zip:'33602', email:'test@example.org' }
const items = ['escape','soul'].map(externalProductId => ({ name:externalProductId, externalProductId, externalVariantId:'42', quantity:1 }))
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

it('quotes two designs sharing the same shirt size separately',async()=>{
  const send = vi.fn(async (_url:string, _options:RequestInit) => Response.json({standard:615}))
  vi.stubGlobal('fetch',send)
  const rates=await fetchPrintifyShippingRates('test','123',recipient,items)
  expect(rates[0].rateCents).toBe(615)
  expect(JSON.parse(String(send.mock.calls[0][1].body)).line_items.map((x:{product_id:string})=>x.product_id)).toEqual(['escape','soul'])
})
it('rejects an incomplete quote before contacting Printify',async()=>{
  const send=vi.fn()
  vi.stubGlobal('fetch',send)
  await expect(fetchPrintifyShippingRates('test','123',recipient,[items[0],{quantity:2}])).rejects.toThrow(/Incomplete/)
  expect(send).not.toHaveBeenCalled()
})
it('keeps supplier orders disabled and never treats receipt as production',async()=>{
  const send=vi.fn(async()=>Response.json({id:'test-id'}))
  vi.stubGlobal('fetch',send)
  const order={items,recipient,externalOrderId:'test',autoConfirm:true}
  vi.stubEnv('PRINTIFY_ORDER_SHOP_ID','456')
  await expect(submitPrintifyOrder('test','123',order)).rejects.toThrow(/disabled/)
  expect(send).not.toHaveBeenCalled()
  vi.stubEnv('PRINTIFY_ORDER_SHOP_ID','123')
  expect(await submitPrintifyOrder('test','123',order)).toMatchObject({status:'pending',autoConfirmed:false})
  expect(send).toHaveBeenCalledTimes(1)
})
it('keeps delivered status with tracking and ignores unknown events',()=>{
  const parse=(type:string)=>parsePrintifyWebhookEvent(JSON.stringify({type,resource:{id:'x',data:{carrier:{tracking_number:'abc'}}}}))
  expect(parse('order:shipment:delivered')).toMatchObject({status:'delivered',trackingNumber:'abc'})
  expect(parse('order:updated')).toBeNull()
})
it('returns supplier cost separately from the retail price',()=>{
  expect(choices([{provider:'printify',externalProductId:'x',title:'Test',variants:[{
    externalVariantId:'1',name:'M',currency:'USD',retailPriceCents:2100,costCents:1050,inStock:true,
  }]}])[0].variants[0]).toMatchObject({cents:2100,costCents:1050})
})
