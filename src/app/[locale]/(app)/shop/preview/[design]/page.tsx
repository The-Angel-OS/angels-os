import {headers} from 'next/headers'
import {getPayload} from 'payload'
import config from '@payload-config'
import {CrewRehearsal} from '@/components/shop/CrewRehearsal'
import {notFound} from 'next/navigation'
import {designs,showCruisinPreview} from '@/components/shop/CruisinPreview'
import {ClearwaterToday} from '@/components/shop/ClearwaterToday'
import {resolveTenantFromHeaders} from '@/utilities/resolveTenantFromHeaders'
export const dynamic='force-dynamic'
export const metadata={title:'Clearwater design preview',robots:{index:false,follow:true}}
export default async function Design({params}:{params:Promise<{design:string}>}){
 const {design}=await params
 const {tenant}=await resolveTenantFromHeaders()
 const item=design==='soul-van'?designs[0]:design==='escape-crew'?designs[1]:null
 if(!item||!showCruisinPreview(tenant?.domain,tenant?.slug,1,false))notFound()
 const payload=await getPayload({config})
 const {user}=await payload.auth({headers:await headers()})
 return <div className="py-6">
   <a href="/shop" className="underline">← Back to both designs</a>
   <h1 className="mt-5 text-3xl font-bold">{item.title}</h1>
   <p className="my-3">{item.copy} Preview only · Orders are closed.</p>
   <img className="rounded-xl w-full object-contain bg-white max-h-[68vh]" src={item.image} alt={item.title+' white shirt mockup'}/>
   <p className="mt-3">White · Catalog sizes {item.sizes.join(' · ')}</p>
    {user?.collection === 'users' && user.roles?.includes('super_admin')&&<CrewRehearsal key={design} design={design} sizes={item.sizes}/>}
   <ClearwaterToday/>
 </div>
}
