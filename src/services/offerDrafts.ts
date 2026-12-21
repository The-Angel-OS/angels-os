export function campaignForReview(input: Record<string, unknown>) {
  if (input.campaignCopy === undefined) return null
  if (input.status !== undefined && input.status !== 'draft')
    throw Error('A campaign proposal requires a draft product.')
  const copy = typeof input.campaignCopy === 'string' ? input.campaignCopy.trim() : ''
  if (copy.length < 5 || copy.length > 160 || /[<>\r\n]|https?:\/\//i.test(copy))
    throw Error('Use 5–160 characters of plain campaign copy without links.')
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.trim().length > 90)
    throw Error('Keep the product headline within 90 characters.')
  return {
    copy,
    headline: input.title.trim(),
    label: 'View product',
    paused: true as const,
    kind: 'house' as const,
  }
}
export type Offer = { id: number; headline: string; copy: string; slug: string; status: string }
export const draftsQuery = `select p.id,d.headline,d.copy,p.slug,p._status as status
from guardian_offer_drafts d join products p on p.id=d.product_id and p.tenant_id=d.tenant_id
where d.tenant_id=$1 and p.deleted_at is null order by d.created_at desc,p.id desc limit 20`
export function variation(d: Offer, eligible: string[]) {
  if (
    d.status !== 'published' ||
    !eligible.includes(d.slug) ||
    !/^([a-z0-9][a-z0-9-]{0,98})$/.test(d.slug)
  )
    return null
  return {
    title: d.headline,
    description: d.copy,
    label: 'View product',
    url: '/products/' + d.slug,
    kind: 'house' as const,
  }
}
