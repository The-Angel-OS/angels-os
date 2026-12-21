import { pool } from '@/services/guardianTurn'
import { journeys } from '@/services/journeys'
import {CommerceBrief} from '@/components/CommerceBrief'
import { getPayload } from 'payload'
import config from '@payload-config'
import { Replay } from './Replay'
export async function SiteInsights({ site }: { site: number }) {
  const db = pool(await getPayload({ config }))
  const [edge, hits, cursor] = await Promise.all([
    db
      .query(
        `select max((g->>'until')::timestamptz) latest,count(*) reports,sum((g->>'blocked')::int) blocked,sum((g->>'challenged')::int) challenged,sum((g->>'rateLimited')::int) limited,bool_or((g->>'limited')::boolean) partial from (select distinct on (m.metadata->'guardian'->>'receipt') m.metadata->'guardian' g from guardian_security_routes r join messages m on m.tenant_id=r.tenant_id and m.space_id=r.space_id and m.channel_ref_id=r.channel_id where r.tenant_id=$1 and m.created_at>=now()-interval '24 hours' and m.metadata->'guardian'->>'kind'='edge-summary' and m.metadata->'guardian'->>'source'='cloudflare' order by m.metadata->'guardian'->>'receipt',m.created_at desc) x`,
        [site],
      )
      .then((r) => r.rows[0])
      .catch(() => null),
    db
      .query(
        `select dense_rank() over(order by visitor_hash)::text visitor,path,created_at as "at" from (select visitor_hash,path,created_at,id from site_visits where tenant_id=$1 and created_at>=now()-interval '7 days' and not is_bot and visitor_hash is not null order by created_at desc,id desc limit 3000) sample order by created_at desc,id desc`,
        [site],
      )
      .then((r) => r.rows)
      .catch(() => null),
    db
      .query('select completed_until from guardian_cf_sync where singleton')
      .then((r) => r.rows[0]?.completed_until)
      .catch(() => null),
  ])
  return (
    <details className="mb-4 rounded-xl border p-4">
      <summary className="cursor-pointer font-semibold">
        Cloudflare &amp; journey playback · this portal
      </summary>
      <div className="mt-4 space-y-3">
        <h3 className="font-semibold">Cloudflare · reports received in 24 hours</h3>
        <p>
          {!edge
            ? 'Reports unavailable'
            : Number(edge.reports)
              ? [
                  edge.blocked + ' blocked',
                  edge.challenged + ' challenged',
                  edge.limited + ' rate limited',
                  edge.reports + ' reports',
                  edge.partial ? 'partial results' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')
              : 'No reports received. Coverage unconfirmed.'}
        </p>
        <p className="text-sm text-muted-foreground">
          Network sync through {cursor ? new Date(cursor).toISOString() : 'unknown'}. Only event
          windows generate reports. Rate limits can overlap blocks.
        </p>
        {!hits && <p>Visit history unavailable.</p>}
        <CommerceBrief payload={await getPayload({config})} site={site} full/>
        <Replay key={site} trails={journeys(hits || [])} />
      </div>
    </details>
  )
}
