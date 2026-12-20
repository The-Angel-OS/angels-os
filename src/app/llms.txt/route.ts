import {getPayload} from 'payload'
import config from '@payload-config'
import {unstable_cache} from 'next/cache'
import {headers} from 'next/headers'
import {resolveTenantFromHeaders} from '@/utilities/resolveTenantFromHeaders'

export const dynamic='force-dynamic'
const sites:Record<string,[number,string,string]>={
 'spacesangels.com':[1,'Angel OS','Portal software, independent publishing and the Leo assistant.'],
 'www.spacesangels.com':[1,'Angel OS','Portal software, independent publishing and the Leo assistant.'],
 'platform.spacesangels.com':[1,'Angel OS','Portal software, independent publishing and the Leo assistant.'],
 'hauntedmoon.spacesangels.com':[50,'Haunted Moon','Interactive lunar fiction and production notes. Invented architecture is part of the story.'],
 'clearwater-cruisin.spacesangels.com':[5,'Clearwater Cruisin Ministries','Florida drives, wildlife videos and reflections.'],
 'uap.spacesangels.com':[46,'UAP Archive','Videos selected by Clearwater Cruisin. Inclusion is not independent corroboration of a claim.'],
 'mlb.spacesangels.com':[45,'My Lunch Break fan archive','Independent fan publication. Not operated or endorsed by the original creator.']
}
const recent=unstable_cache(async (id:number)=>{
 const db=await getPayload({config})
 return (await db.find({collection:'posts',where:{tenant:{equals:id},_status:{equals:'published'},access:{equals:'public'}},depth:0,limit:12,sort:'-createdAt',select:{title:true,slug:true,sourceUrl:true}})).docs
},['editorial-guide-v1'],{revalidate:600})
export async function GET(){
 const host=(await headers()).get('host')?.toLowerCase()||''
 const site=sites[host]
 if(!Array.isArray(site))return new Response('Unavailable',{status:404})
 const [id,title,summary]=site
 const {tenantId}=await resolveTenantFromHeaders()
 if(tenantId!==id)return new Response('Unavailable',{status:404})
 const root='https://'+host
 const lines=['# '+title,'','> '+summary,'','## Directory','- [Home]('+root+'/)','- [Posts]('+root+'/posts)','- [Sitemap]('+root+'/sitemap.xml)','- Remote MCP (requires portal authorization) '+root+'/api/mcp','','## Recent public posts']
 for(const p of await recent(id)){
  const name=String(p.title).replace(/[\[\]\r\n]/g,' ').slice(0,150)
  const source=p.sourceUrl&&/^https:\/\/[^\s()]+$/.test(p.sourceUrl)?' · [Original source]('+p.sourceUrl+')':''
  lines.push('- ['+name+']('+root+'/posts/'+encodeURIComponent(p.slug||'')+')'+source)
 }
 return new Response(lines.join('\n')+'\n',{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'public, max-age=120, s-maxage=600','X-Robots-Tag':'noindex'}})
}
