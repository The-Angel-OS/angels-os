import { timingSafeEqual } from 'node:crypto'
import { getPayload } from 'payload'
import config from '@payload-config'
import { stamp } from '@/middleware/guardianRelay'
import { deliver, validSignal } from '@/services/guardianSecurity'

export async function POST(req: Request) {
  const secret=process.env.PAYLOAD_SECRET
  const signature=req.headers.get('x-guardian-signature') || ''
  const size=Number(req.headers.get('content-length'))
  if (!secret || secret.length<32 || !/^[a-f0-9]{64}$/.test(signature) || !(size>0 && size<=256))
    return new Response(null,{status:403})
  const body=await req.text()
  if (!timingSafeEqual(new TextEncoder().encode(signature), new TextEncoder().encode(await stamp(body,secret))))
    return new Response(null,{status:403})
  const signal=JSON.parse(body)
  if(!validSignal(signal))return new Response(null,{status:400})
  const result=await deliver(await getPayload({config}),signal)
  if(result==='delivered') console.info('guardian.security_delivered')
  return new Response(null,{status:204})
}

