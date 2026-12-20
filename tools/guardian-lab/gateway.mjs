// Public authentication boundary. The lab itself only accepts private service bindings.
const utf8 = new TextEncoder()
const deny = () => new Response(null, {status: 404})
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (!env.GUARDIAN_REVIEW_KEY || request.method !== 'POST' || url.pathname !== '/review' ||
        url.search || url.protocol !== 'https:' || request.headers.get('content-type') !== 'application/json') return deny()
    const stamp = request.headers.get('x-guardian-time') || ''
    const signature = request.headers.get('x-guardian-signature') || ''
    const length = Number(request.headers.get('content-length'))
    if (!/^\d{13}$/.test(stamp) || Math.abs(Date.now()-Number(stamp))>30000 ||
        !/^[a-f0-9]{64}$/.test(signature) || !Number.isInteger(length) || length<1 || length>24000) return deny()
    const body = await request.text()
    if (utf8.encode(body).length !== length) return deny()
    const key = await crypto.subtle.importKey('raw',utf8.encode(env.GUARDIAN_REVIEW_KEY),{name:'HMAC',hash:'SHA-256'},false,['verify'])
    const mac = Uint8Array.from(signature.match(/../g), n=>parseInt(n,16))
    if (!await crypto.subtle.verify('HMAC',key,mac,utf8.encode('review-v1\n'+stamp+'\n'+body))) return deny()
    const response = await env.LAB.fetch('https://internal/review',{method:'POST',headers:{'content-type':'application/json'},body})
    if (response.status!==200 && response.status!==400) return new Response(null,{status:502})
    const {status,revision,reviewRequired,engine} = await response.json()
    return Response.json({status,revision,reviewRequired,engine},{status:response.status,headers:{'cache-control':'no-store'}})
  }
}
