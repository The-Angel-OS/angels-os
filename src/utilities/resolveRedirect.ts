import type { Payload } from 'payload'

/**
 * resolveRedirect — consult the tenant's official `@payloadcms/plugin-redirects`
 * collection for a path that didn't match any real route. Called from the
 * frontend 404 paths (single-segment [slug] page and multi-segment catch-all)
 * just before notFound().
 */
export async function resolveRedirect(
  payload: Payload,
  tenantId: number | string | undefined,
  rawPath: string,
): Promise<string | null> {
  if (!tenantId) return null
  let path = String(rawPath || '').split('?')[0].split('#')[0]
  if (!path.startsWith('/')) path = `/${path}`
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)
  const lower = path.toLowerCase()
  if (lower === '/') return null

  try {
    const result = await payload.find({
      collection: 'redirects' as never,
      where: {
        and: [
          { tenant: { equals: tenantId } },
          { from: { in: path === lower ? [path] : [path, lower] } },
        ],
      } as never,
      limit: 1,
      depth: 1,
      overrideAccess: true,
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const doc = result.docs[0] as any
    if (!doc) return null

    // Official @payloadcms/plugin-redirects shape: { to: { type: 'custom'|'reference', url?, reference? } }
    if (typeof doc.to === 'string') {
      return doc.to.trim() || null
    }
    if (doc.to?.type === 'reference' && doc.to?.reference?.value) {
      const refVal = doc.to.reference.value
      const slug = typeof refVal === 'object' && refVal ? refVal.slug : null
      if (typeof slug === 'string' && slug.trim()) {
        return doc.to.reference.relationTo === 'posts' ? `/posts/${slug}` : `/${slug}`
      }
    }
    const url = typeof doc.to?.url === 'string' ? doc.to.url.trim() : ''
    return url || null
  } catch {
    return null // a redirect-lookup failure must never break the 404 page
  }
}
