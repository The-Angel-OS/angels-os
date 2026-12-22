import { enrollmentSpaces, canEnroll } from '@/utilities/enrollmentSpaces'
import type { CollectionAfterChangeHook } from 'payload'

/**
 * autoJoinSpaces — When a TenantMembership becomes active, auto-join
 * the user to eligible shared spaces in that tenant.
 *
 * This closes the gap where:
 * - `autoJoinTenantSpaces` (Users hook) only fires on user creation
 * - `tenant-invite-accept` endpoint handles invitation flow
 * - But direct admin additions or status changes (pending → active) had no hook
 *
 * Fires on both create and update so both new memberships and
 * status transitions are handled. Idempotent and non-fatal.
 */
/**
 * The AI Bus is a system space (slug `ai-bus`) seeded `private`. Ordinary members
 * must NOT get a space-membership row to it — it surfaces in the sidebar via a
 * dedicated special-case in fetchUserSpaces, and its channel/message read access
 * stays governed by the canonical resolver. Private spaces require separate authorization.
 */


export const autoJoinSpaces: CollectionAfterChangeHook = async ({ doc, operation, req }) => {
  // Only proceed when membership is active
  if (doc.status !== 'active') return doc

  const userId = typeof doc.user === 'number' ? doc.user : (doc.user as any)?.id
  const tenantId = typeof doc.tenant === 'number' ? doc.tenant : (doc.tenant as any)?.id

  if (!userId || !tenantId) return doc

  try {
    const { payload } = req

    // Only public and community spaces qualify.
    const spaces = await payload.find({
      collection: 'spaces',
      where: enrollmentSpaces(tenantId),
      sort: 'createdAt',
      limit: 100,
      depth: 0,
      overrideAccess: true,
      req, // same transaction: this hook runs inside the tenant-create tx
    })

    if (spaces.totalDocs === 0) return doc

    for (const space of spaces.docs.filter(canEnroll)) {
      try {
        // Check if membership already exists (idempotent)
        const existing = await payload.find({
          collection: 'space-memberships',
          where: {
            user: { equals: userId },
            space: { equals: space.id },
          },
          limit: 1,
          depth: 0,
          overrideAccess: true,
          req,
        })

        if (existing.totalDocs > 0) continue // Already a member

        // Create space membership — preserve req.transactionID while satisfying
        // @payloadcms/plugin-multi-tenant's tenant field filterOptions when req.user
        // is null (e.g. public POST /api/users signup). Without this, Payload throws
        // ValidationError on `tenant` and calls killTransaction(req), silently
        // rolling back the entire parent user signup transaction!
        const systemReq = {
          ...req,
          user: { ...(req.user || {}), id: userId, roles: ['super_admin'] } as any,
        }
        await payload.create({
          collection: 'space-memberships',
            context:{guardianEnrollment:'tenant-join'},
          data: {
            user: userId as number,
            space: space.id as number,
            role: 'member',
            status: 'active',
            joinedAt: new Date().toISOString(),
            tenant: tenantId as number,
          },
          overrideAccess: true,
          req: systemReq,
        })

        payload.logger.info(
          `[autoJoinSpaces] User ${userId} auto-joined space "${space.name}" (tenant ${tenantId})`,
        )
      } catch (err) {
        // Non-fatal per space — continue to next
        payload.logger.warn(
          `[autoJoinSpaces] Failed to join user ${userId} to space "${space.name}": ${err}`,
        )
      }
    }
  } catch (err) {
    // Non-fatal — membership is already saved
    req.payload.logger.warn(
      `[autoJoinSpaces] Hook failed for user ${userId}, tenant ${tenantId}: ${err}`,
    )
  }

  return doc
}
