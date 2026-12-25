export function isLeoThread(slug: unknown): slug is string {
  return typeof slug === 'string' && /^dm-.*-leo$/i.test(slug)
}

// The server checks membership and ownership. Reject inconsistent client state too.
export function verifiedLeo(user: unknown, slug: unknown, space: unknown) {
  if (
    !/^[1-9]\d*$/.test(String(user)) ||
    typeof slug !== 'string' ||
    slug !== 'dm-' + user + '-leo' ||
    !/^[1-9]\d*$/.test(String(space)) ||
    !Number.isSafeInteger(Number(space))
  )
    return null
  return { slug, spaceId: String(space) }
}
