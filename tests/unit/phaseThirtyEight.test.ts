import {it,expect} from 'vitest'
import {previewFreight} from '@/components/merchantPlan'
const terms={target:500,rate:300,fixed:30,reserve:100}
const estimate=(cap:number|null)=>previewFreight(terms,1129,2695,535,cap)
it('includes the full freight cost and rounds one fee on the buyer total',()=>{
 expect(estimate(null)).toEqual({seller:535,buyer:0,total:2695,left:820,meets:true})
 expect(estimate(0)).toEqual({seller:0,buyer:535,total:3230,left:1339,meets:true})
 expect(estimate(500)).toEqual({seller:500,buyer:35,total:2730,left:854,meets:true})
 expect(estimate(1000)).toEqual(estimate(null))
})
it('rejects negative or fractional subsidies and flags below-target plans',()=>{
 for(const bad of [-1,0.25,NaN,Infinity]) expect(estimate(bad)).toBeNull()
 expect(previewFreight({...terms,target:821},1129,2695,535,null)?.meets).toBe(false)
})
