import type { Payload } from 'payload'
import { randomUUID } from 'node:crypto'
import { alertHost, protectedChannels } from '../middleware/guardianRelay'

type Route = { tenant_id:number, space_id:number, channel_id:number, channel_slug:string, domain:string }
export type Signal = { host:string, count:number, at:number }

export function validSignal(value: unknown, now = Date.now()): value is Signal {
  const s = value as Signal
  return !!s && typeof s.host === 'string' && alertHost(s.host) === s.host &&
    Number.isSafeInteger(s.at) && Math.abs(s.at-now)<60000 &&
    Number.isSafeInteger(s.count) && s.count >= 8 && s.count <= 1073741824 && (s.count & (s.count-1))===0
}

export async function deliver(db: Payload, signal: Signal) {
  if (!validSignal(signal)) throw Error('Invalid event')
  const pool=(db.db as unknown as {pool:{query:(sql:string,args:unknown[])=>Promise<{rows:Route[]}>}}).pool
  const claim=randomUUID()
  const row=(await pool.query(`UPDATE guardian_security_routes SET claim=$2,lease_until=now()+interval '90 seconds'
    WHERE domain=$1 AND (last_sent IS NULL OR last_sent<=now()-interval '15 minutes')
      AND (lease_until IS NULL OR lease_until<now()) RETURNING *`,[signal.host,claim])).rows[0]
  if (!row) return 'suppressed'
  const {tenant_id:tenant,space_id:space,channel_id:channelRef,channel_slug:channel}=row
  try {
    const [t,s,c]=await Promise.all([
      db.findByID({collection:'tenants',id:tenant,depth:0}),
      db.findByID({collection:'spaces',id:space,depth:0}),
      db.findByID({collection:'channels',id:channelRef,depth:0}),
    ])
    if(t.status!=='active'||t.domain!==signal.host||s.tenant!==tenant||s.visibility!=='private'||
        c.tenant!==tenant||c.space!==space||c.slug!==channel||!protectedChannels.includes(channel))
      throw Error('Invalid private route')
    const time=new Date(signal.at).toISOString()
    const text=['Leo · Guardian traffic alert',signal.host+' · '+time,
      'Core rejected at least '+signal.count+' requests for reserved paths within one minute on one worker.',
      'This is a traffic signal. It does not establish unauthorized access. Check service health and restricted HTTP records for the same interval.',
      'Additional alerts for this portal are muted for 15 minutes.'].join('\n')
    await db.create({collection:'messages',depth:0,data:{
      tenant,space,channel,channelRef,messageType:'ai_agent',content:{text},
      metadata:{guardian:{kind:'security-burst',from:'Leo',source:'core',count:signal.count,at:time}},
    }})
    await pool.query('UPDATE guardian_security_routes SET last_sent=now(),claim=NULL,lease_until=NULL WHERE tenant_id=$1 AND claim=$2',[tenant,claim])
    return 'delivered'
  } catch (error) {
    await pool.query('UPDATE guardian_security_routes SET claim=NULL,lease_until=NULL WHERE tenant_id=$1 AND claim=$2',[tenant,claim])
    throw error
  }
}
