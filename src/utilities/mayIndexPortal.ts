import { isPortalClaimed } from './isPortalClaimed'

// Publisher-approved, staff-owned sites only. Never infer approval from staff membership.
// Search eligibility does not grant a claim or any other portal privilege.
const editorialSites=new Set(['50:hauntedmoon:hauntedmoon.spacesangels.com','45:mlb:mlb.spacesangels.com','46:uap:uap.spacesangels.com'])
export async function mayIndexPortal(tenant:{id:number|string;slug?:string|null;domain?:string|null}){
  const key=[tenant.id,tenant.slug,tenant.domain].join(':')
  return editorialSites.has(key)||await isPortalClaimed(tenant.id)
}
