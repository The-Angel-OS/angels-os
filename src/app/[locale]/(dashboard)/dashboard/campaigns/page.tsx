import {requirePortalManager} from '@/utilities/requirePortalManager'
import CampaignDesk from './CampaignDesk'
export const dynamic='force-dynamic'
export default async function Campaigns(){
 await requirePortalManager()
 return <CampaignDesk/>
}
