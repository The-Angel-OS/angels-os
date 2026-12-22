import type { Where } from 'payload'

// Portal membership never grants entry to private, invite-only or personal spaces.
export function enrollmentSpaces(tenantId: number | string): Where {
  return {
    and: [
      { tenant: { equals: tenantId } },
      { slug: { not_equals: 'ai-bus' } },
      { visibility: { in: ['community', 'public'] } },
    ],
  }
}

export function canEnroll(space: {
  slug?: string | null
  visibility?: string | null
  isSystem?: boolean | null
}) {
  return (
    !space.isSystem &&
    space.slug !== 'ai-bus' &&
    !space.slug?.startsWith('my-nimue-') &&
    (space.visibility === 'community' || space.visibility === 'public')
  )
}
