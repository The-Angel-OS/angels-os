import type { Payload } from 'payload'
export type Shortcut = { key: string; url: string; label: string; kind: string }
export function validShortcuts(value: unknown): string[] {
  return Array.isArray(value)
    ? Array.from(
        new Set(
          value.filter(
            (x): x is string =>
              typeof x === 'string' && /^(posts|products|events):[1-9]\d{0,9}$/.test(x),
          ),
        ),
      ).slice(0, 12)
    : []
}
export async function menuTargets(
  payload: Payload,
  tenant: number,
  keys?: string[],
): Promise<Shortcut[]> {
  // Public Posts access resolves the portal by slug, even for local Payload calls.
  if (!Number.isSafeInteger(tenant) || tenant < 1) return []
  const site = await payload.findByID({
    collection: 'tenants',
    id: tenant,
    depth: 0,
    select: { slug: true },
  })
  if (typeof site?.slug !== 'string' || !site.slug) return []
  const slug = site.slug
  const groups = await Promise.all(
    (['posts', 'events', 'products'] as const).map(async (collection) => {
      const ids = keys
        ?.filter((k) => k.startsWith(collection + ':'))
        .map((k) => Number(k.split(':')[1]))
      if (ids && !ids.length) return []
      const result = await payload.find({
        collection,
        depth: 0,
        limit: keys ? 12 : 50,
        sort: '-updatedAt',
        req: { headers: new Headers({ 'x-tenant-id': slug }) },
        overrideAccess: false,
        where: {
          and: [
            { tenant: { equals: tenant } },
            collection === 'events'
              ? { status: { in: ['upcoming', 'live'] } }
              : { _status: { equals: 'published' } },
            ...(collection === 'products' ? [
              { or: [{ availableUntil: { exists: false } }, { availableUntil: { greater_than: new Date().toISOString() } }] },
              { or: [{ inventory: { exists: false } }, { inventory: { greater_than: 0 } }, { enableVariants: { equals: true } }] },
            ] : []),
            ...(ids ? [{ id: { in: ids } }] : []),
          ],
        },
        select: { title: true, slug: true },
      })
      return result.docs.flatMap((d) =>
        typeof d.slug === 'string' && typeof d.title === 'string' && d.title && /^[\w-]+$/.test(d.slug)
          ? [
              {
                key: collection + ':' + d.id,
                url: '/' + collection + '/' + d.slug,
                label: d.title,
                kind: collection,
              },
            ]
          : [],
      )
    }),
  )
  const links = groups.flat()
  return keys ? keys.flatMap((k) => links.filter((x) => x.key === k)) : links
}
