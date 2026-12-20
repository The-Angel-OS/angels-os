import type { Payload } from 'payload'
import { randomUUID } from 'node:crypto'
import { protectedChannels } from '../middleware/guardianRelay'
import { collect, configured, interval, summary, windowEnd } from './cloudflareCollector'

type Route={tenant_id:number,domain:string,space_id:number,channel_id:number,channel_slug:string}
type Row=Route & { completed_until:string|null }
type Pool={query:(sql:string,values?:unknown[])=>Promise<{rows:Row[]}>}

export async function syncCloudflare(db:Payload,now=Date.now()){
  const credentials=configured(process.env)
  if(!credentials)return {state:'configuration-required'}
  const pool=(db.db as unknown as {pool:Pool}).pool
  const latest=windowEnd(now)
  const claim=randomUUID()
  const cursor=(await pool.query(`UPDATE guardian_cf_sync SET claim=$1, lease_until=now()+interval '4 minutes'
    WHERE singleton AND (lease_until IS NULL OR lease_until<now())
    AND (completed_until IS NULL OR completed_until<$2) RETURNING completed_until`,[claim,new Date(latest)])).rows[0]
  if(!cursor)return {state:'busy-or-current'}
  try {
    const last=cursor.completed_until?new Date(cursor.completed_until).getTime():latest-interval
    // Include one missed hour at most and respect an existing partial-hour cursor.
    const end=latest
    const since=Math.max(last,end-2*interval)
    if(since>last)db.logger.warn('guardian.cloudflare_history_gap')
    const {totals,limited,calls}=await collect(credentials,end,fetch,since)
    const routes=(await pool.query('SELECT tenant_id,domain,space_id,channel_id,channel_slug FROM guardian_security_routes')).rows
    let delivered=0, skipped=0
    for(const route of routes){
      const {tenant_id:tenant,domain,space_id:space,channel_id:channelRef,channel_slug:channel}=route
      const counts=totals.get(domain)
      if(!counts)continue
      const [t,s,c]=await Promise.all([
        db.findByID({collection:'tenants',id:tenant,depth:0}),
        db.findByID({collection:'spaces',id:space,depth:0}),
        db.findByID({collection:'channels',id:channelRef,depth:0}),
      ])
      if(t.status!=='active'||t.domain!==domain||s.tenant!==tenant||s.visibility!=='private'||
        c.tenant!==tenant||c.space!==space||c.slug!==channel||!protectedChannels.includes(channel)){
        db.logger.warn('guardian.cloudflare_private_route_unavailable')
        skipped++
        continue
      }
      const key='cf-'+tenant+'-'+end
      // On retries, a previously persisted message is the delivery receipt.
      const exists=await pool.query(`SELECT 1 FROM messages WHERE tenant_id=$1 AND space_id=$2
        AND channel_ref_id=$3 AND created_at>=$4 AND metadata->'guardian'->>'receipt'=$5 LIMIT 1`,
        [tenant,space,channelRef,new Date(since),key])
      if(exists.rows.length)continue
      if(!(await pool.query('SELECT 1 FROM guardian_cf_sync WHERE singleton AND claim=$1 AND lease_until>now()',[claim])).rows.length)
        throw Error('Cloudflare delivery lease expired')
      await db.create({collection:'messages',depth:0,data:{
        tenant,space,channel,channelRef,messageType:'ai_agent',content:{text:summary(domain,end,counts,limited,since)},
        metadata:{guardian:{kind:'edge-summary',from:'Leo',source:'cloudflare',receipt:key,until:new Date(end).toISOString(),
          blocked:counts.blocked,challenged:counts.challenged,rateLimited:counts.rateLimited,limited}},
      }})
      delivered++
    }
    const unassigned=[...totals.keys()].filter(host=>!routes.some(r=>r.domain===host)).length
    if(unassigned)db.logger.warn('guardian.cloudflare_unmapped_hosts')
    await pool.query(`UPDATE guardian_cf_sync SET completed_until=$2, last_success=now(), claim=NULL,lease_until=NULL
      WHERE singleton AND claim=$1`,[claim,new Date(end)])
    db.logger.info({msg:'guardian.cloudflare_checked',delivered,skipped,unassigned,limited,calls})
    return {state:'checked',delivered,skipped,unassigned,limited,calls}
  }finally{
    await pool.query('UPDATE guardian_cf_sync SET claim=NULL,lease_until=NULL WHERE singleton AND claim=$1',[claim])
  }
}
