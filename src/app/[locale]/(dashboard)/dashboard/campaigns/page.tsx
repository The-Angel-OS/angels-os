import {requirePortalManager} from '@/utilities/requirePortalManager'
import {listings} from '@/services/storeShelf'
import {getPayload} from 'payload'
import config from '@payload-config'
import {resolveTenantFromHeaders} from '@/utilities/resolveTenantFromHeaders'
import CampaignDesk from './CampaignDesk'
export const dynamic='force-dynamic'
export default async function Campaigns(){
 await requirePortalManager()
 const {tenantId}=await resolveTenantFromHeaders()
 const items=tenantId?await listings(await getPayload({config}),tenantId).catch(()=>[]):[]
 return <CampaignDesk products={items}/>
}
