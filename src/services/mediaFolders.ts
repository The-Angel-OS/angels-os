import type {Payload} from 'payload'
import {pool} from './guardianTurn'
export const folders=['mine','photos','receipts','screenshots','uploads','week']
type Query={tenant:number;user:number;folder:string;day:string;q:string;type:string;page:number;limit:number}
export async function folderPage(payload:Payload,x:Query){
  if(!folders.includes(x.folder)||!x.tenant||!x.user)throw Error('Missing media scope')
  // Resolve ownership from the authenticated creator or their own channel attachment.
  // Never hydrate all messages, private OCR text or cross-tenant media.
  const {rows}=await pool(payload).query(`
    WITH linked AS (
      SELECT a.media_id,bool_or(m.channel=$3) category
      FROM messages m JOIN messages_attachments a ON a._parent_id=m.id
      WHERE m.tenant_id=$1 AND m.author_id=$2 AND m.status='active' AND a.media_id IS NOT NULL
      GROUP BY a.media_id
    ), selection AS (
      SELECT f.id,f.created_at FROM media f LEFT JOIN linked l ON l.media_id=f.id
      WHERE f.tenant_id=$1 AND CASE
        WHEN $3='week' THEN (f.created_by_id=$2 OR l.media_id IS NOT NULL) AND f.created_at>=now()-interval '7 days'
        WHEN $3='mine' THEN f.created_by_id=$2 OR l.media_id IS NOT NULL
        WHEN $3='uploads' THEN f.created_by_id=$2
        ELSE l.category OR (f.created_by_id=$2 AND (
          ($3='screenshots' AND f.filename ~* '^(screenshot|screen[ _-]?shot)') OR
          ($3='photos' AND f.filename ~* '^(img|pxl|dsc|mvimg)[_-]') OR
          ($3='receipts' AND f.filename ~* '^receipt'))) END
      AND ($4::date IS NULL OR (f.created_at AT TIME ZONE 'America/New_York')::date=$4::date)
      AND ($5='' OR strpos(lower(coalesce(f.filename,'') || ' ' || coalesce(f.alt,'')),lower($5))>0)
      AND CASE $6 WHEN 'image' THEN f.mime_type LIKE 'image/%' WHEN 'video' THEN f.mime_type LIKE 'video/%'
        WHEN 'document' THEN f.mime_type NOT LIKE 'image/%' AND f.mime_type NOT LIKE 'video/%' ELSE true END
    ) SELECT (SELECT count(*)::int FROM selection) AS total,
      ARRAY(SELECT id FROM selection ORDER BY created_at DESC,id DESC LIMIT $7 OFFSET $8) AS ids`,
    [x.tenant,x.user,x.folder,x.day||null,x.q,x.type,x.limit,(x.page-1)*x.limit])
  const {total,ids}=rows[0] as {total:number;ids:number[]}
  const docs=ids.length?(await payload.find({collection:'media',depth:0,overrideAccess:true,limit:x.limit,
    where:{and:[{tenant:{equals:x.tenant}},{id:{in:ids}}]},sort:['-createdAt','-id']})).docs:[]
  return {docs,totalDocs:total,totalPages:Math.max(1,Math.ceil(total/x.limit)),page:x.page}
}
