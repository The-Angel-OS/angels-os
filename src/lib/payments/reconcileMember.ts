import type {Payload} from 'payload'
import type {ParsedWebhookEvent} from './types'
import {getCheckoutIntent, getPlatformSquareEnv} from './config'
import {squareBaseUrl} from './providers/square'

type Event = {merchant_id?:string; created_at?:string; data?:{object?:{invoice?:{status?:string;location_id?:string};subscription?:{location_id?:string}}}}
type Member = {id:number;tenant:number;status:string;metadata?:{ref?:string;lastSquareEvent?:string};currentPeriodEnd?:string}
export function lifecycleChange(member:Member, parsed:ParsedWebhookEvent, event:Event) {
  const at = Date.parse(event.created_at||'')
  const previous = Date.parse(member.metadata?.lastSquareEvent||'')
  if (!Number.isFinite(at) || at <= previous || member.status === 'canceled') return null
  const status = parsed.status
  if (status !== 'canceled' && status !== 'active' && status !== 'past_due') return null
  if (parsed.eventType==='invoice.payment_made' && event.data?.object?.invoice?.status!=='PAID') return null
  const end = parsed.currentPeriodEnd
  return {
    status:status as "active"|"canceled"|"past_due",
    ...(end && Date.parse(end) > (Date.parse(member.currentPeriodEnd||'') || 0) ? {currentPeriodEnd:end} : {}),
    metadata:{...member.metadata,lastSquareEvent:event.created_at,lastSquareEventId:parsed.eventId},
  }
}

// Only invoked after Square signature verification. Never infer a subscription from an email.
export async function reconcileMember(payload:Payload, parsed:ParsedWebhookEvent, event:Event) {
  if (!parsed.subscriptionId || !event.merchant_id ||
      !['invoice.payment_made','subscription.updated'].includes(parsed.eventType)) return false
  const key='square:'+parsed.subscriptionId
  const {docs}=await payload.find({collection:'memberships',where:{stripeSubscriptionId:{equals:key}},limit:2,depth:0,overrideAccess:true})
  if(docs.length!==1)return false
  const member=docs[0] as unknown as Member
  if(!member.metadata?.ref)return false
  const intent=await getCheckoutIntent(payload,member.metadata.ref)
  const env=getPlatformSquareEnv()
  if (!intent || intent.kind!=='membership' || intent.provider!=='square' ||
      intent.environment!==env.environment || Number(intent.tenantId)!==Number(member.tenant))return false
  const location=event.data?.object?.subscription?.location_id || event.data?.object?.invoice?.location_id
  if(!location)return false
  if(intent.chargeModel==='direct'){
    if(intent.connectedLocationId!==location||intent.connectedMerchantId!==event.merchant_id)return false
  }else{
    if(!env.accessToken||location!==env.locationId)return false
    const res=await fetch(squareBaseUrl(env.environment)+'/v2/locations/'+encodeURIComponent(location),{
      headers:{Authorization:'Bearer '+env.accessToken},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000),
    })
    if(!res.ok)throw Error('Could not confirm platform location')
    if((await res.json()).location?.merchant_id!==event.merchant_id)return false
  }
  const data=lifecycleChange(member,parsed,event)
  if(!data)return false
  const saved=await payload.update({collection:'memberships',where:{and:[
    {id:{equals:member.id}},{tenant:{equals:member.tenant}},{stripeSubscriptionId:{equals:key}},
    {updatedAt:{equals:docs[0].updatedAt}},
  ]},data,overrideAccess:true})
  if(saved.docs.length!==1)throw Error('Subscription changed during reconciliation')
  return true
}
