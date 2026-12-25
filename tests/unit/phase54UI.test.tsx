// @vitest-environment jsdom
import React from 'react'
import { it, expect, vi, afterEach } from 'vitest'
import { render, fireEvent, screen, cleanup } from '@testing-library/react'
import {DiscoveryCards} from '@/components/shop/DiscoveryCards'
import {CrewRehearsal} from '@/components/shop/CrewRehearsal'
afterEach(()=>{cleanup();localStorage.clear();vi.unstubAllGlobals()})
it('keeps favorite links in the selected portal across visits',()=>{
 const cards=[{id:1,slug:'oak',title:'Oak',date:'2026',image:''}]
 const open=(portal:string)=>render(<DiscoveryCards cards={cards} portal={portal}/>)
 open('a')
 fireEvent.click(screen.getByText(/Save story/))
 cleanup()
 open('b')
 expect(screen.getByText(/Favorites on/).textContent).toContain('(0)')
 cleanup()
 open('a')
 fireEvent.click(screen.getByText('Remove'))
 expect(screen.getByText(/Favorites on/).textContent).toContain('(0)')
})
it('discards quotes on a size change and requires explicit refund confirmation',async()=>{
 const fetcher=vi.fn(async (_path:string,_init:RequestInit)=>({ok:true,json:async()=>({price:2495,total:2990,shipping:495,key:'key',verified:true})}))
 vi.stubGlobal('fetch',fetcher)
 render(<CrewRehearsal design="soul-van" sizes={['M','L']}/>)
 expect(fetcher).not.toHaveBeenCalled()
 fireEvent.click(screen.getByText('Review test total'))
 await screen.findByText(/Confirm sandbox/)
 fireEvent.change(screen.getByRole('combobox'),{target:{value:'L'}})
 fireEvent.click(screen.getByText('Review test total'))
 fireEvent.click(await screen.findByText(/Confirm sandbox/))
 await screen.findByText(/full refund verified/)
 expect(fetcher.mock.calls.map(([,init])=>JSON.parse(String(init.body)).action)).toEqual(['review','review','confirm'])
})
