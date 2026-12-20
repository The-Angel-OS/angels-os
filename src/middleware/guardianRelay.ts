export const protectedChannels = ['hm-guardian','cc-guardian','aos-guardian','guardian-security']

export function alertHost(host: string) {
  const site = host.toLowerCase().replace(/\.$/,'')
  if (site === 'spacesangels.com') return 'www.spacesangels.com'
  return /^[a-z0-9-]{1,63}\.spacesangels\.com$/.test(site) ? site : null
}

export async function stamp(body: string, secret: string) {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw',enc.encode(secret),{ name: 'HMAC', hash: 'SHA-256' },false,['sign'])
  const mac = await crypto.subtle.sign('HMAC',key,enc.encode('guardian-security-v1\n'+body))
  return Array.from(new Uint8Array(mac), b=>b.toString(16).padStart(2,'0')).join('')
}

// Never use a request-supplied origin for the internal handoff.
export async function relayBurst(site: string, count: number) {
  const host = alertHost(site)
  if (!host) return
  try {
    const secret = process.env.PAYLOAD_SECRET
    if (!secret || secret.length < 32) throw Error()
    const body = JSON.stringify({host,count,at:Date.now()})
    const response = await fetch('http://127.0.0.1:'+(process.env.PORT || '3000')+'/api/guardian-burst',{
      method:'POST', body, redirect:'error', signal:AbortSignal.timeout(12000),
      headers:{'content-type':'application/json','x-guardian-signature':await stamp(body,secret)},
    })
    if (!response.ok) throw Error()
  } catch { console.warn('guardian.delivery_failed') }
}
