import {requirePortalManager} from '@/utilities/requirePortalManager'
import {draftsQuery} from '@/services/offerDrafts'
import {pool} from '@/services/guardianTurn'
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
 const drafts=tenantId?await pool(await getPayload({config})).query(draftsQuery,[tenantId]).then(r=>r.rows).catch(()=>[]):[]
 return <CampaignDesk products={items} drafts={drafts}/>
}
