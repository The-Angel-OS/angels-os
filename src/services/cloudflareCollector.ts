import { alertHost } from '../middleware/guardianRelay'

export const interval = 60 * 60_000
const delay = 5 * 60_000
const cap = 1000
export const windowEnd = (now:number) => Math.floor((now-delay)/interval)*interval
export type Totals = { blocked:number, challenged:number, rateLimited:number }
type Event = {action:string,source:string,host:string,datetime:string}
type Credentials = {zone:string,token:string}
export const query = `query GuardianEvents($zoneTag: string, $filter: FirewallEventsAdaptiveFilter_InputObject) {
  viewer { zones(filter:{zoneTag:$zoneTag}) {
    firewallEventsAdaptive(filter:$filter, limit:1000, orderBy:[datetime_ASC]) {
      datetime action source host:clientRequestHTTPHost
    }
  } }
}`
export function configured(env:NodeJS.ProcessEnv):Credentials | null {
  const zone=env.CLOUDFLARE_ZONE_ID?.trim(), token=env.CLOUDFLARE_ANALYTICS_TOKEN?.trim()
  return zone && /^[a-f0-9]{32}$/i.test(zone) && token ? {zone,token} : null
}
export async function collect(credentials:Credentials, end:number, send:typeof fetch=fetch, since=end-interval) {
  const totals = new Map<string,Totals>()
  let limited=false
  let calls=0
  async function visit(start:number, stop:number, depth:number):Promise<void> {
    // Use adjacent half-open UTC windows.
    const filter={datetime_geq:new Date(start).toISOString(),datetime_lt:new Date(stop).toISOString()}
    const response=await send('https://api.cloudflare.com/client/v4/graphql',{
      method:'POST',headers:{Authorization:'Bearer '+credentials.token,'Content-Type':'application/json'},
      body:JSON.stringify({query,variables:{zoneTag:credentials.zone,filter}}),
      redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)
    })
    calls++
    if(!response.ok)throw Error('Cloudflare Analytics HTTP '+response.status)
    const payload=await response.json()
    const zones=payload?.data?.viewer?.zones
    const events:Event[]=zones?.[0]?.firewallEventsAdaptive
    if(payload?.errors?.length || zones?.length!==1 || !Array.isArray(events))
      throw Error('Cloudflare Analytics query unavailable. Check zone and Analytics Read permissions.')
    if(events.length>=cap && depth<2){
      const mid=start+Math.floor((stop-start)/2000)*1000
      await visit(start,mid,depth+1)
      await visit(mid,stop,depth+1)
      return
    }
    if(events.length>=cap)limited=true
    for(const item of events){
      const time=Date.parse(item?.datetime)
      if(!Number.isFinite(time)||time<start||time>=stop||typeof item?.host!=='string')continue
      const host=alertHost(item.host)
      if(!host)continue
      const block=item.action==='block'
      const challenge=['challenge','jschallenge','managed_challenge','managedchallenge','js_challenge'].includes(item.action)
      if(!block&&!challenge)continue
      const row=totals.get(host)||{blocked:0,challenged:0,rateLimited:0}
      if(block){
        row.blocked++
        if(['ratelimit','rateLimit','rate_limit'].includes(item.source))row.rateLimited++
      }else row.challenged++
      totals.set(host,row)
    }
  }
  await visit(since,end,0)
  return {totals,limited,calls}
}
export function summary(domain:string,end:number,t:Totals,limited:boolean,since=end-interval){
  const start=new Date(since).toISOString().slice(0,16).replace('T',' ')
  return ['Leo · Cloudflare Security Events',domain+' · '+start+'–'+new Date(end).toISOString().slice(11,16)+' UTC',
    'Blocked events · '+t.blocked+' ('+t.rateLimited+' attributed to rate limiting)',
    'Challenges issued · '+t.challenged+'. Challenges can be passed.',
    'Sampled Cloudflare events, separate from Core denials. Multiple events can refer to one request.',
    limited?'High volume · The result limit was reached. Review Security Events in Cloudflare.':'',
  ].filter(Boolean).join('\n')
}
