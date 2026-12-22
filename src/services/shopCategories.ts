// Mirror the public shop listing before search and pagination. Never expose post-only labels.
export const shopCategorySQL = `select distinct c.id,c.title
 from products p join products_rels r on r.parent_id=p.id and r.path='categories'
 join categories c on c.id=r.categories_id and c.tenant_id=p.tenant_id
 where p.tenant_id=$1 and p._status='published' and p.deleted_at is null and (p.available_until is null or p.available_until>now())
 and (p.inventory is null or p.inventory>0 or p.enable_variants=true) order by c.title,c.id`
export function shopCategoryId(value: unknown) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 && id <= 2147483647 ? id : null
}
