import { describe, expect, it, vi } from 'vitest'
import { cartSeller, requireSeller } from '@/lib/payments/seller'
import { spreadshopLink } from '@/utilities/spreadshopLink'
import { getMembershipPlans, starterPlans } from '@/utilities/membershipPlans'
import { getJsonSetting } from '@/services/SettingService'
vi.mock('@/services/SettingService', () => ({getJsonSetting: vi.fn(), setJsonSetting: vi.fn()}))

describe('creator checkout', () => {
  const seller = { merchantId: 'one', locationId: 'store', accessToken: 'test', environment: 'production' as const, connectedAt: '' }
  const intent = { connectedMerchantId: 'one', connectedLocationId: 'store', environment: 'production' } as any
  it('allows a matching seller', () => expect(() => requireSeller('square', seller, 'production', intent)).not.toThrow())
  it.each([null, {...seller,locationId:''}, {...seller,accessToken:''}, {...seller,merchantId:'two'},
    {...seller,locationId:'other'}, {...seller,expiresAt:'2000-01-01'}, {...seller,environment:'sandbox' as const}])(
    'refuses a missing or changed seller %#', creds => expect(() => requireSeller('square', creds, 'production',intent)).toThrow())
  it('rejects switching providers', () => expect(() => requireSeller('paypal',seller,'production')).toThrow())
  it('requires a single known seller on every item', () => {
    const a = {product:{tenant:{id:1}}}
    expect(cartSeller([a,{product:{tenant:1}}],1)).toBe(1)
    expect(cartSeller([a,{product:{tenant:2}}],1)).toBeNull()
    expect(cartSeller([a,{}],1)).toBeNull()
    expect(cartSeller([a],2)).toBeNull()
  })
  it('only recognizes trusted supplier links', () => {
    const link = (url:string) => spreadshopLink({root:{children:[{children:[{type:'link', fields:{url}}]}]}})
    const url = 'https://my-lunch-break.myspreadshop.com/shirt?productType=123'
    expect(link(url)).toBe(url)
    expect(link('https://my-lunch-break.myspreadshop.com.other.test/x')).toBeUndefined()
    expect(link('javascript:alert(1)')).toBeUndefined()
  })
  it('seeds hidden tiers without saving, respects cleared and custom menus', async () => {
    const plans = await getMembershipPlans({} as any, 1)
    expect(plans.map(p=>p.amountCents)).toEqual([0,100,1000,2500,10000])
    expect(plans.every(p=>p.active === false)).toBe(true)
    plans[0].active=true
    expect(starterPlans()[0].active).toBe(false)
    for(const menu of [[],[{id:'custom'}]]){
      vi.mocked(getJsonSetting).mockResolvedValueOnce(menu)
      expect(await getMembershipPlans({} as any,2)).toEqual(menu)
    }
  })
})
