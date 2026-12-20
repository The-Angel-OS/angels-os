import type {Payload} from 'payload'
import {pool} from './guardianTurn'
import {getJsonSetting,setSetting} from './SettingService'

type Findings={at:string;missing:number;unmatched:number;unverified:number;untimed:number}
const scope={entityName:'ScheduledJobs',entityId:'global',tenantId:1}
const key='guardian-channel-audit'
export function placeAudit(payload:Payload){return getJsonSetting<Findings>(payload,scope,key)}
export async function inspectPlaces(payload:Payload){
 const {rows}=await pool(payload).query(`
  WITH recent AS (SELECT m.id,m.channel_ref_id,m.space_id,m.channel,m.tenant_id,m.content->'metadata' AS meta
    FROM messages m WHERE m.status='active' AND m.created_at>now()-interval '30 days'
    AND m.channel NOT LIKE 'dm-%' AND m.visibility IN ('tenant','network')),
  sources AS (SELECT r.*,a.media_id FROM recent r JOIN messages_attachments a ON a._parent_id=r.id WHERE a.media_id IS NOT NULL)
  SELECT
   count(*) FILTER(WHERE f.id IS NULL)::int missing,
   count(*) FILTER(WHERE c.id IS NULL)::int unmatched,
   count(*) FILTER(WHERE f.id IS NOT NULL AND f.created_by_id IS NULL)::int unverified,
   count(*) FILTER(WHERE s.meta->>'autoRouted'='true' AND s.meta->>'sourceTime' IS NULL)::int untimed
  FROM sources s LEFT JOIN media f ON f.id=s.media_id AND f.tenant_id=s.tenant_id
  LEFT JOIN channels c ON c.id=s.channel_ref_id AND c.space_id=s.space_id AND c.tenant_id=s.tenant_id AND c.slug=s.channel`)
 const report={at:new Date().toISOString(),...rows[0]} as Findings
 await setSetting(payload,scope,key,JSON.stringify(report),{isPrivate:true})
 return report
}
