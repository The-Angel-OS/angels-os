// @vitest-environment jsdom
import { renderHook, waitFor, cleanup,act } from '@testing-library/react'
import {it,expect,vi,afterEach} from 'vitest'
import {useChat} from '@/components/ChatControl/useChat'
import {verifiedLeo} from '@/utilities/privateChannel'
afterEach(()=>{cleanup();vi.unstubAllGlobals();localStorage.clear()})
it('binds signed-in history, sends and stream to the same portal DM despite saved photos',async()=>{
 localStorage.setItem('angelos.activeChannel.18','photos')
 history.replaceState({},'','/posts/dog-park')
 const calls:{url:string,body:any}[]=[]
 vi.stubGlobal('fetch',vi.fn(async (url:string,opts:RequestInit)=>{
 calls.push({url,body:opts?.body?JSON.parse(String(opts.body)):null})
 if(url.includes('/channels?'))return Response.json({docs:[{id:917,slug:'photos',isDefault:true}]})
 if(url.includes('/messages?'))return Response.json({docs:[],totalDocs:0})
 if(url.endsWith('/chat/send'))return Response.json({id:1})
 return new Response(null,{status:403})
 }))
 const {result}=renderHook(()=>useChat('18','dm-3-leo',{tenantId:'5',privateUser:'3'}))
 await waitFor(()=>expect(calls[0].url).toContain('where[channel][equals]=dm-3-leo&where[tenant][equals]=5'))
 expect(calls[0].url).toContain('where[space][equals]=18')
 act(()=>result.current.switchChannel('photos'))
 expect(result.current.activeChannel).toBe('dm-3-leo')
 await act(async()=>{await result.current.sendMessage('Review this post')})
 expect(calls.find(c=>c.url.endsWith('/chat/send'))?.body).toMatchObject({channel:'dm-3-leo',space:18,privateLeo:true})
 expect(calls.find(c=>c.url.endsWith('/leo/stream'))?.body).toMatchObject({channelSlug:'dm-3-leo',spaceId:'18',pageContext:{pathname:'/posts/dog-park'}})
 expect(calls.some(c=>c.url.includes('photos')||c.url.includes('/channels?')||c.url.endsWith('/api/leo'))).toBe(false)
})
it('does not read or send if the identity changes',async()=>{
 const f=vi.fn();vi.stubGlobal('fetch',f)
 const {result}=renderHook(()=>useChat('18','dm-3-leo',{tenantId:'5',privateUser:'4'}))
 await act(async()=>{await result.current.sendMessage('test')})
 expect(f).not.toHaveBeenCalled()
 expect(verifiedLeo('3','photos','18')).toBeNull()
 expect(verifiedLeo('3','dm-3-leo',null)).toBeNull()
})
