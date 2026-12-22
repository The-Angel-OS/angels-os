import type { FilterOptions } from 'payload'

export const categorySQL = `select c.id,c.title,coalesce(x.scope,'auto') scope,
 (select count(*)::int from posts_rels r join posts p on p.id=r.parent_id where r.path='categories' and r.categories_id=c.id and p.tenant_id=c.tenant_id) posts,
 (select count(*)::int from products_rels r join products p on p.id=r.parent_id where r.path='categories' and r.categories_id=c.id and p.tenant_id=c.tenant_id and p.deleted_at is null) products,
 (select count(*)::int from angel_journal.media_labels l where l.category_id=c.id and l.tenant_id=c.tenant_id) media
 from categories c left join angel_journal.category_scope x on x.category_id=c.id and x.tenant_id=c.tenant_id where c.tenant_id=$1 order by c.title,c.id`
export const grantsSQL = `select m.id,m.user_id,s.name,m.updated_at::text revision,m.created_at,m.enrollment_source,r.decision
 from space_memberships m join spaces s on s.id=m.space_id left join angel_journal.grant_reviews r on r.membership_id=m.id and r.tenant_id=m.tenant_id and r.revision=m.updated_at
 where m.tenant_id=$1 and s.tenant_id=$1 and s.visibility='private' and m.status='active' and m.role='member' and (m.created_at at time zone 'UTC')::time>=time '03:00' and (m.created_at at time zone 'UTC')::time<time '03:05' order by (r.decision is null) desc,m.id`
export const reviewSQL = `insert into angel_journal.grant_reviews(tenant_id,membership_id,revision,decision,manager_id)
 select $1,m.id,m.updated_at,$4,$5 from space_memberships m join spaces s on s.id=m.space_id
 where m.tenant_id=$1 and s.tenant_id=$1 and s.visibility='private' and m.status='active' and m.role='member' and (m.created_at at time zone 'UTC')::time>=time '03:00' and (m.created_at at time zone 'UTC')::time<time '03:05' and m.id=$2 and m.updated_at=$3::timestamptz
 on conflict(tenant_id,membership_id,revision) do update set decision=excluded.decision,manager_id=excluded.manager_id,reviewed_at=now() returning membership_id`
export const labelSQL = `insert into angel_journal.media_labels(tenant_id,media_id,category_id,manager_id)
 select $1,f.id,c.id,$4 from media f join categories c on c.tenant_id=f.tenant_id
 left join angel_journal.category_scope x on x.category_id=c.id and x.tenant_id=c.tenant_id
 where f.tenant_id=$1 and f.id=$2 and c.id=$3 and coalesce(x.scope,'media') in ('shared','media')
 on conflict(media_id) do update set category_id=excluded.category_id,manager_id=excluded.manager_id,updated_at=now() where media_labels.tenant_id=$1 returning media_id`
export const scopeSQL = `insert into angel_journal.category_scope(tenant_id,category_id,scope,manager_id)
 select $1,id,$3,$4 from categories where tenant_id=$1 and id=$2
 on conflict(category_id) do update set scope=excluded.scope,manager_id=excluded.manager_id,updated_at=now() where category_scope.tenant_id=$1 returning category_id`
export const editorialSQL = `select distinct c.id,c.title,c.slug from categories c join posts_rels r on r.categories_id=c.id and r.path='categories' join posts p on p.id=r.parent_id and p.tenant_id=c.tenant_id where c.tenant_id=$1 and p._status='published' and p.access='public' and (p.published_on is null or p.published_on<=now()) order by c.title,c.id`
type Surface = 'media' | 'posts' | 'products'
export function canAssign(c: Record<Surface, number> & { scope: string }, surface: Surface) {
  return (
    c.scope === 'shared' ||
    c.scope === surface ||
    (c.scope === 'auto' && (c[surface] > 0 || !(c.media + c.products + c.posts)))
  )
}
export function choicesFor(surface: Surface): FilterOptions {
  return async ({ req, data, id }) => {
    const t = data?.tenant ?? req.headers.get('x-tenant-id')
    const site = Number(typeof t === 'object' ? t?.id : t)
    if (!Number.isSafeInteger(site) || site <= 0) return false
    const { pool } = await import('./guardianTurn')
    const { rows } = await pool(req.payload).query(categorySQL, [site])
    const ids = rows.filter((r) => canAssign(r, surface)).map((r) => r.id)
    const table = surface === 'posts' ? 'posts' : 'products'
    const existing = id
      ? (
          await pool(req.payload).query(
            'select r.categories_id from ' +
              table +
              '_rels r join ' +
              table +
              " d on d.id=r.parent_id where r.path='categories' and d.tenant_id=$1 and d.id=$2",
            [site, id],
          )
        ).rows.map((r) => r.categories_id)
      : []
    return {
      id: {
        in: rows.filter((r) => ids.includes(r.id) || existing.includes(r.id)).map((r) => r.id),
      },
      tenant: { equals: site },
    }
  }
}
export function validDecision(op: unknown, id: number, value: string) {
  const key = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= 2147483647
  return (
    key(id) &&
    (op === 'scope'
      ? ['auto', 'posts', 'products', 'shared', 'media'].includes(value)
      : op === 'review'
        ? ['confirmed', 'investigate'].includes(value)
        : op === 'label' &&
          (value === 'remove' || (/^[1-9]\d*$/.test(value) && key(Number(value)))))
  )
}
export const sources = ['onboarding', 'activation', 'tenant-join', 'account-join', 'invitation']
export function enrollmentSource(context: unknown) {
  return typeof context === 'string' && sources.includes(context) ? context : 'other'
}
