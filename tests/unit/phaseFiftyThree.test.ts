import {it,expect} from 'vitest'
import {marginRange} from '@/services/merchantMath'
import {buildAggregateSql} from '@/endpoints/site-log-report'
import {applyNavOrder} from '@/utilities/navPartition'
const row={label:'White M',stock:true,cost:1129,retail:1411,shipping:[495,399,799]}
it('compares every catalog rate without changing the saved price',()=>{
 expect(marginRange(row,2495)).toEqual([567,967])
 expect(marginRange(row,1411)).toEqual([-517,-117])
 expect(row.retail).toBe(1411)
})
it('withholds estimates for unknown rates, costs and unavailable variants',()=>{
 for(const change of [{shipping:[]},{stock:false},{cost:null}])expect(marginRange({...row,...change},2495)).toBeNull()
})
it('keeps preview reading separate from shop product views',()=>{
 const sql=buildAggregateSql('engagement',false)
 expect(sql).toContain('story>preview')
 expect(sql).toContain('product>shop')
 expect(sql).toContain('GROUP BY tenant_id, visitor_hash')
})
it('orders mixed top-level links',()=>{
 const urls=['/a','/posts/b','/products/c','/events/d']
 expect(applyNavOrder(urls.map(url=>({link:{url}})),[...urls].reverse()).map(x=>x.link.url)).toEqual([...urls].reverse())
})
