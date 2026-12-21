import type { PayloadHandler, Payload } from 'payload'
import { applyRateLimit } from '@/utilities/apiRateLimiter'
import { pool } from './guardianTurn'
import { measure } from './measures'
export const engagement: PayloadHandler = async (req) => {
  const host = req.headers.get('host') || ''
  if (
    !/^(?:[a-z0-9-]+\.)?spacesangels\.com$/.test(host) ||
    req.headers.get('origin') !== 'https://' + host ||
    req.headers.get('sec-gpc') === '1'
  )
    return new Response(null, { status: 403 })
  const limit = applyRateLimit(req, 'default')
  if (limit) return limit
  if (
    !req.headers.get('content-type')?.startsWith('application/json') ||
    Number(req.headers.get('content-length') || 9999) > 350
  )
    return new Response(null, { status: 400 })
  const item = measure(await req.json?.().catch(() => null))
  if (!item) return new Response(null, { status: 400 })
  if(new URL(req.url||'', 'https://localhost').searchParams.get('preview')==='1')return new Response(null,{status:204})
  const domain = host === 'spacesangels.com' ? 'www.spacesangels.com' : host
  const result = await pool(req.payload).query(
    `insert into guardian_engagement as e(tenant,day,kind,source,hits,seconds,depth,exits)
 select id,(now() at time zone 'UTC')::date,$2,$3,1,$4,$5,$6 from tenants where domain=$1
 on conflict(tenant,day,kind,source) do update set hits=e.hits+1,seconds=e.seconds+excluded.seconds,depth=e.depth+excluded.depth,exits=e.exits+excluded.exits returning hits`,
    [domain, item.kind, item.source, item.seconds, item.depth, item.exit ? 1 : 0],
  )
  return new Response(null, { status: result.rows.length ? 204 : 404 })
}
export async function summary(payload: Payload, site: number) {
  const db = pool(payload)
  const [metrics, visits, orders, edge] = await Promise.all([
    db
      .query(
        `select kind,source,sum(hits)::int hits,round(sum(seconds)/sum(hits))::int seconds,round(sum(depth)/sum(hits))::int depth,sum(exits)::int exits from guardian_engagement where tenant=$1 and day>=(now() at time zone 'UTC')::date-6 group by kind,source order by kind,source`,
        [site],
      )
      .catch(() => null),
    db
      .query(
        `select count(*) filter(where created_at>=now()-interval '7 days')::int recent,count(*) filter(where created_at<now()-interval '7 days')::int prior from site_visits where tenant_id=$1 and created_at>=now()-interval '14 days' and not is_bot`,
        [site],
      )
      .catch(() => null),
    db
      .query(
        "select count(*)::int total from orders where tenant_id=$1 and created_at>=now()-interval '7 days'",
        [site],
      )
      .catch(() => null),
    db
      .query(
        `select max((g->>'until')::timestamptz) latest,count(*) reports,sum((g->>'blocked')::int) blocked,sum((g->>'challenged')::int) challenged,sum((g->>'rateLimited')::int) limited,bool_or((g->>'limited')::boolean) partial from (select distinct on (m.metadata->'guardian'->>'receipt') m.metadata->'guardian' g from guardian_security_routes r join messages m on m.tenant_id=r.tenant_id and m.space_id=r.space_id and m.channel_ref_id=r.channel_id where r.tenant_id=$1 and m.created_at>=now()-interval '24 hours' and m.metadata->'guardian'->>'kind'='edge-summary' and m.metadata->'guardian'->>'source'='cloudflare' order by m.metadata->'guardian'->>'receipt',m.created_at desc) x`,
        [site],
      )
      .catch(() => null),
  ])
  return {
    metrics: metrics?.rows,
    traffic: visits?.rows[0],
    orders: orders?.rows[0]?.total,
    edge: edge?.rows[0],
  }
}
