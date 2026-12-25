import {getPayload} from 'payload'
import config from '@payload-config'
import {resolveTenantFromHeaders} from '@/utilities/resolveTenantFromHeaders'
import {CrewFollow} from './CrewFollow'

export async function ClearwaterToday({exclude}:{exclude?:string}){
  const {tenant,tenantId}=await resolveTenantFromHeaders()
  if(!tenantId || tenant?.domain!=='clearwater-cruisin.spacesangels.com'||tenant.slug!=='clearwater-cruisin') return null
  const payload=await getPayload({config})
  const since=new Date()
  const result=await payload.find({collection:'posts',depth:1,limit:24,sort:'-publishedOn',
    select:{title:true,slug:true,meta:true,publishedOn:true},
    req:{headers:new Headers({'x-tenant-id':tenant.slug})},overrideAccess:false,
    where:{and:[{tenant:{equals:tenantId}},{access:{equals:'public'}},{_status:{equals:'published'}},
      {publishedOn:{less_than_equal:since.toISOString()}}]}}).catch(()=>null)
  const posts=(result?.docs||[]).filter(p=>p.title && p.slug && p.slug!==exclude && /^[a-z0-9-]+$/i.test(p.slug))
  if(!posts.length) return null
  const feature=posts[Math.floor(since.getTime()/86400000)%posts.length]
  const cards=[feature,...posts.filter(p=>p.id!==feature.id).slice(0,2)]
  return <section className="container my-8" aria-label="Clearwater Today">
    <div className="rounded-3xl bg-slate-950 text-white p-5 sm:p-7">
      <div className="flex flex-wrap justify-between items-center gap-4 mb-5">
        <div><p className="uppercase text-xs tracking-widest text-amber-300">On the road with Max, Daisy and Mika</p>
        <h2 className="text-3xl font-semibold mt-2">Clearwater Today</h2></div>
        <CrewFollow newest={String(posts[0].id)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map((p,i)=>{
          const image=p.meta?.image
          const url=typeof image==='object' && image && image.url
          return <a key={p.id} href={'/posts/'+p.slug} className="block overflow-hidden rounded-xl border border-slate-700 bg-slate-900 hover:border-amber-300 focus-visible:ring-2">
            {url && <img loading="lazy" src={url} alt="" className="w-full aspect-video object-cover"/>}
            <div className="p-4"><p className="text-xs text-amber-300">{i===0?'Daily pick':'Recent adventure'} · {String(p.publishedOn).slice(0,10)}</p>
            <h3 className="mt-2 text-base font-semibold">{p.title.replace(/^\d{6}\s+/,'')}</h3></div>
          </a>
        })}
      </div>
      <nav className="flex flex-wrap gap-5 mt-5 text-sm underline underline-offset-4" aria-label="Explore Clearwater">
        <a href="/videos">More drives</a><a href="/shop">See both shirt designs</a><a href="/community">Community</a>
      </nav>
    </div>
  </section>
}
