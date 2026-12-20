import type {Payload} from 'payload'
import {getSetting, setJsonSetting} from '@/services/SettingService'
import {getBillingMode, type BillingMode} from '@/utilities/billingMode'

const scope = (tenantId:string|number) => ({tenantId,entityName:'billing',entityId:'config'})

export async function membershipMode(payload:Payload,tenantId:string|number):Promise<BillingMode>{
  const stored=await getSetting(payload,scope(tenantId),'membership-mode')
  if (stored == null) return getBillingMode(payload,tenantId)
  const mode=JSON.parse(stored)
  if (mode !== 'platform-direct' && mode !== 'connect') throw new Error('Invalid membership seller')
  return mode
}

export async function saveMembershipMode(payload:Payload,tenantId:string|number,mode:BillingMode){
  await setJsonSetting(payload,scope(tenantId),'membership-mode',mode,{isPrivate:true})
}
