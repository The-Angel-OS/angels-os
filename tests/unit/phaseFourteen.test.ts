import {describe,it,expect,vi} from 'vitest'
import {choices,selectedDraft,storefront} from '../../src/lib/fulfillment/catalog'
import type {PODSyncProduct} from '../../src/lib/fulfillment/types'
import type {ParsedWebhookEvent} from '../../src/lib/payments/types'
vi.mock('../../src/lib/payments/config',()=>({}))
vi.mock('../../src/lib/payments/providers/square',()=>({}))
import {lifecycleChange} from '../../src/lib/payments/reconcileMember'

describe('Partner shop',()=>{
  it('accepts a hosted shop root only',()=>{
    expect(storefront('https://edgewater.printify.me/')).toEqual({url:'https://edgewater.printify.me',provider:'Printify'})
    for(const s of ['http://x.printify.me','https://x.printify.me.example.org','https://user@x.printify.me','https://x.printify.me/checkout','https://x.printify.me/?ref=abc'])expect(storefront(s)).toBeNull()
  })
  const variant={name:'Oak',currency:'USD',inStock:true,retailPriceCents:3400,externalVariantId:'1'}
  const products=[{title:'Sign',provider:'printify',externalProductId:'ab',variants:[variant,{...variant,externalVariantId:'2',inStock:false}]}] as unknown as PODSyncProduct[]
  const pick={productId:'ab',variantId:'1',cents:3400,provider:'printify'}
  it('imports a single available option at the same price',()=>{
    expect(choices(products)[0].variants).toHaveLength(1)
    expect(selectedDraft(products,pick)?.variants).toEqual([variant])
    for(const change of [{provider:'printful'},{variantId:'2'},{cents:100},{productId:'zz'}])expect(selectedDraft(products,{...pick,...change})).toBeNull()
  })
})
describe('Square lifecycle',()=>{
  const member={id:1,tenant:2,status:'active',metadata:{lastSquareEvent:'2026-01-02'}}
  const paid={eventType:'invoice.payment_made',status:'active',currentPeriodEnd:'2026-02-01'} as ParsedWebhookEvent
  const event={created_at:'2026-01-03',data:{object:{invoice:{status:'PAID'}}}}
  it('requires a new, paid invoice',()=>{
    expect(lifecycleChange(member,paid,event)?.currentPeriodEnd).toBe('2026-02-01')
    expect(lifecycleChange(member,paid,{created_at:event.created_at})).toBeNull()
    expect(lifecycleChange(member,paid,{...event,created_at:'2026-01-02'})).toBeNull()
  })
  it('preserves final cancellation and later entitlement dates',()=>{
    expect(lifecycleChange({...member,status:'canceled'},paid,event)).toBeNull()
    expect(lifecycleChange({...member,currentPeriodEnd:'2026-03-01'},paid,event)).not.toHaveProperty('currentPeriodEnd')
  })
})
