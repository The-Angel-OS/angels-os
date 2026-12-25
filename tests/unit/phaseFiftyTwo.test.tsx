import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {expect,it} from 'vitest'
import {CruisinPreview,showCruisinPreview} from '@/components/shop/CruisinPreview'
import {buildAggregateSql} from '@/endpoints/site-log-report'
it('limits the preview to the Clearwater shop landing page',()=>{
 const h='clearwater-cruisin.spacesangels.com',s='clearwater-cruisin'
 expect(showCruisinPreview(h,s,1,false)).toBe(true)
 expect(showCruisinPreview(h,'elsewhere',1,false)).toBe(false)
 expect(showCruisinPreview('www.spacesangels.com',s,1,false)).toBe(false)
 expect(showCruisinPreview(h,s,2,false)).toBe(false)
 expect(showCruisinPreview(h,s,1,true)).toBe(false)
})
it('shows both size ranges without pricing, order controls or draft links',()=>{
 const html=renderToStaticMarkup(<CruisinPreview/>)
 expect(html).toContain('Soul Van at Sunset')
 expect(html).toContain('Escape Crew')
 expect(html.match(/<li /g)).toHaveLength(18)
 expect(html).not.toMatch(/<button|<form|cart|checkout|price|\$|href="\/products/i)
})
it('groups within each portal and requires a later product view',()=>{
 const sql=buildAggregateSql('engagement',false,true)
 expect(sql).toContain('GROUP BY tenant_id, visitor_hash')
 expect(sql).toContain('product>shop')
 expect(sql).toContain('visitor_hash IS NOT NULL')
})
