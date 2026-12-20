import type {Payload} from 'payload'

export async function coverQueue(payload:Payload) {
  const result = await payload.find({
    collection:'posts', overrideAccess:true, depth:0, limit:12, sort:'-publishedAt',
    where:{and:[{tenant:{equals:1}},{_status:{equals:'published'}},{'meta.image':{exists:false}}]},
    select:{title:true},
  })
  return { total:result.totalDocs, items:result.docs.map(p=>({id:Number(p.id),title:p.title})) }
}
