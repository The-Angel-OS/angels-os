/**
 * Beta Drip Auto-Conversion Tracker (Zero DB Migrations)
 *
 * When a user signs up, logs in (web, Google OAuth, OTP, or Nimue), or joins a
 * Circle, checks if their email matches a `Contacts` lead on Tenant #1
 * (e.g. Sprint G 498 Clerk LMS alumni). If found:
 *   1. Marks `contactStatus: 'accepted'` and `inviteStatus: 'accepted'`.
 *   2. Stops any active `sequence-enrollments` for that contact so they never
 *      receive follow-up "please join the beta" emails after already joining.
 *
 * Always fire-and-forget / non-fatal so auth flows never slow down or fail.
 */
import type { Payload } from 'payload'

export async function markBetaContactConverted(
  payload: Payload,
  rawEmail?: string | null,
): Promise<boolean> {
  const email = String(rawEmail || '').trim().toLowerCase()
  if (!email || !email.includes('@')) return false

  try {
    const contactRes = await payload.find({
      collection: 'contacts',
      where: {
        and: [
          { tenant: { equals: 1 } },
          { email: { equals: email } },
        ],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    const contact = contactRes.docs?.[0] as
      | { id: number | string; contactStatus?: string; inviteStatus?: string }
      | undefined
    if (!contact) return false

    if (contact.contactStatus !== 'accepted' || contact.inviteStatus !== 'accepted') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (payload.update as any)({
        collection: 'contacts',
        id: contact.id,
        data: {
          contactStatus: 'accepted',
          inviteStatus: 'accepted',
        },
        depth: 0,
        overrideAccess: true,
      })
    }

    // Stop any active drip enrollments for this contact
    const activeEnr = await payload.find({
      collection: 'sequence-enrollments',
      where: {
        and: [
          { contact: { equals: contact.id } },
          { status: { equals: 'active' } },
        ],
      },
      limit: 20,
      depth: 0,
      overrideAccess: true,
    })

    for (const enr of activeEnr.docs as Array<{ id: number | string }>) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (payload.update as any)({
        collection: 'sequence-enrollments',
        id: enr.id,
        data: {
          status: 'stopped',
          stoppedReason: 'manual',
          nextSendAt: null,
        },
        depth: 0,
        overrideAccess: true,
      })
    }

    return true
  } catch {
    return false
  }
}
