export const reviewSQL = `select f.id,min(c.slug) as channel,min(m.created_at) as synced,
(count(distinct c.slug)=1 and f.filename not like '%-aos1-%'
and bool_and(coalesce((m.content->'metadata'->>'mediaUrl')=f.url,false))
and bool_and(m.content->'metadata'->>'sourceTime' is null and m.content->'metadata'->>'syncOwner' is null)
and not exists(select 1 from messages_attachments other join messages msg on other._parent_id=msg.id where other.media_id=f.id and (msg.author_id is distinct from $2 or msg.tenant_id is distinct from $1 or msg.space_id is distinct from $3))) as eligible,
exists(select 1 from angel_journal.legacy_notes n where n.tenant_id=$1 and n.owner_id=$2 and n.space_id=$3 and n.media_id=f.id) as noted
from messages m join channels c on c.id=m.channel_ref_id and c.space_id=m.space_id and c.tenant_id=m.tenant_id
join messages_attachments a on a._parent_id=m.id
join media f on f.id=a.media_id and f.tenant_id=m.tenant_id and f.id::text=m.content->'metadata'->>'mediaId'
where m.tenant_id=$1 and m.author_id=$2 and m.space_id=$3 and m.status='active' and c.source='native' and c.type='general'
and m.content->'metadata'->>'autoRouted'='true' and f.created_by_id is null group by f.id`

export const noteSQL = `with candidates as (${reviewSQL})
insert into angel_journal.legacy_notes(tenant_id,owner_id,space_id,media_id)
select $1,$2,$3,id from candidates where eligible and not noted and id=any($4::int[])
and (select count(*) from candidates where eligible and not noted and id=any($4::int[]))=cardinality($4::int[])
on conflict do nothing returning media_id`

export function validBatch(ids: unknown): ids is number[] {
  return (
    Array.isArray(ids) &&
    ids.length > 0 &&
    ids.length <= 200 &&
    new Set(ids).size === ids.length &&
    ids.every((i) => Number.isSafeInteger(i) && i > 0 && i <= 2147483647)
  )
}
