/**
 * LiveKit Token Endpoint — POST /api/livekit/token
 *
 * Generates a short-lived LiveKit access token for the current user to join:
 *   1. Space channel room: `{ spaceId, channelSlug }` → room `{tenantSlug}-{spaceSlug}-{channelSlug}`
 *      (requires active `space-memberships` or `super_admin`)
 *   2. Event virtual/hybrid room: `{ eventId }` → room `{tenantSlug}-event-{eventSlug}`
 *      (host / portal manager / super_admin always allowed; attendees MUST hold a
 *       confirmed `event-registrations` ticket — returns HTTP 402 for unpaid paid events
 *       or HTTP 403 for unregistered free events!)
 *
 * @see https://docs.livekit.io/server/generating-tokens/
 */
import type { PayloadHandler } from 'payload'
import { AccessToken } from 'livekit-server-sdk'
import { applyRateLimit } from '@/utilities/apiRateLimiter'
import { canManagePortal } from '@/utilities/canManagePortal'

export interface EventPaywallCheckResult {
  allowed: boolean
  statusCode: 200 | 400 | 402 | 403
  role?: 'host' | 'attendee'
  error?: string
  requiresTicket?: boolean
  requiresRegistration?: boolean
}

/**
 * Pure, unit-testable gate evaluating whether a user can join an Event's LiveKit room.
 */
export function evaluateEventLiveKitAccess(params: {
  eventStatus?: string | null
  isPaidEvent: boolean
  isHostOrManager: boolean
  hasActiveRegistration: boolean
}): EventPaywallCheckResult {
  if (params.eventStatus === 'cancelled') {
    return {
      allowed: false,
      statusCode: 400,
      error: 'This event has been cancelled.',
    }
  }
  if (params.isHostOrManager) {
    return { allowed: true, statusCode: 200, role: 'host' }
  }
  if (params.hasActiveRegistration) {
    return { allowed: true, statusCode: 200, role: 'attendee' }
  }
  if (params.isPaidEvent) {
    return {
      allowed: false,
      statusCode: 402,
      requiresTicket: true,
      error: 'A confirmed event ticket is required to join this live room.',
    }
  }
  return {
    allowed: false,
    statusCode: 403,
    requiresRegistration: true,
    error: 'Please register for this event before joining the live room.',
  }
}

export const liveKitTokenHandler: PayloadHandler = async (req) => {
  const { payload, user } = req

  if (!user) {
    return Response.json({ error: 'Authentication required.' }, { status: 401 })
  }

  const rateLimited = applyRateLimit(req, 'default')
  if (rateLimited) return rateLimited

  const apiKey = process.env.LIVEKIT_API_KEY
  const apiSecret = process.env.LIVEKIT_API_SECRET
  const liveKitUrl = process.env.NEXT_PUBLIC_LIVEKIT_URL

  if (!apiKey || !apiSecret || !liveKitUrl) {
    return Response.json(
      { error: 'LiveKit is not configured. Missing LIVEKIT_API_KEY, LIVEKIT_API_SECRET, or NEXT_PUBLIC_LIVEKIT_URL.' },
      { status: 503 },
    )
  }

  let body: Record<string, unknown>
  try {
    body = (await (req as Request).json()) as Record<string, unknown>
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const { spaceId, channelSlug, eventId } = body
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const userRoles = (user as any).roles || []
  const isSuperAdmin = Array.isArray(userRoles) && userRoles.includes('super_admin')

  let roomName: string
  let grantRole: 'host' | 'attendee' = 'attendee'

  if (eventId !== undefined && eventId !== null && String(eventId).trim() !== '') {
    // ── Mode B: Paywalled Event LiveKit Room ─────────────────────────────
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const event = (await (payload.findByID as any)({
        collection: 'events',
        id: eventId,
        depth: 1,
        overrideAccess: true,
      })) as Record<string, any> | null

      if (!event) {
        return Response.json({ error: 'Event not found.' }, { status: 404 })
      }

      const tenant =
        typeof event.tenant === 'object' && event.tenant !== null ? event.tenant : null
      const tenantId = tenant?.id ?? (typeof event.tenant === 'number' || typeof event.tenant === 'string' ? event.tenant : null)
      const tenantSlug = tenant?.slug || 'default'
      const eventSlug = event.slug || String(eventId)

      const hostId =
        typeof event.host === 'object' && event.host !== null ? event.host.id : event.host
      const isEventHost = hostId != null && String(hostId) === String(user.id)
      const isManager =
        isSuperAdmin ||
        isEventHost ||
        (tenantId != null && (await canManagePortal(payload, user, tenantId)))

      const pricing = event.pricing || {}
      const isPaidEvent = Boolean(!pricing.isFree && Number(pricing.amount) > 0)

      let hasActiveRegistration = false
      if (!isManager) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const userEmail = String((user as any).email || '').trim().toLowerCase()
        const matchOr: Array<Record<string, unknown>> = [{ attendee: { equals: user.id } }]
        if (userEmail) {
          matchOr.push({ email: { equals: userEmail } })
        }
        const regs = await payload.find({
          collection: 'event-registrations',
          where: {
            and: [
              { event: { equals: event.id } },
              { or: matchOr },
              { status: { not_in: ['cancelled', 'waitlisted'] } },
            ],
          } as never,
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })
        hasActiveRegistration = (regs.docs || []).length > 0
      }

      const decision = evaluateEventLiveKitAccess({
        eventStatus: event.status,
        isPaidEvent,
        isHostOrManager: isManager,
        hasActiveRegistration,
      })

      if (!decision.allowed) {
        return Response.json(
          {
            error: decision.error,
            requiresTicket: Boolean(decision.requiresTicket),
            requiresRegistration: Boolean(decision.requiresRegistration),
            ...(isPaidEvent
              ? {
                  priceAmount: Number(pricing.amount),
                  currency: String(pricing.currency || 'USD').toUpperCase(),
                }
              : {}),
          },
          { status: decision.statusCode },
        )
      }

      grantRole = decision.role || 'attendee'
      roomName = `${tenantSlug}-event-${String(eventSlug)}`
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/-+/g, '-')
    } catch {
      return Response.json({ error: 'Failed to verify event access.' }, { status: 500 })
    }
  } else {
    // ── Mode A: Space Channel LiveKit Room ───────────────────────────────
    if (!spaceId || !channelSlug) {
      return Response.json(
        { error: 'Either eventId OR spaceId and channelSlug are required.' },
        { status: 400 },
      )
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const space = (await payload.findByID({
        collection: 'spaces',
        id: spaceId as number,
        depth: 1,
      })) as any

      if (!space) {
        return Response.json({ error: 'Space not found.' }, { status: 404 })
      }

      const tenant =
        typeof space.tenant === 'object' && space.tenant !== null ? space.tenant : null
      const tenantSlug = tenant?.slug || 'default'
      const spaceSlug = space.slug || String(spaceId)

      roomName = `${tenantSlug}-${spaceSlug}-${String(channelSlug)}`
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/-+/g, '-')
    } catch {
      return Response.json({ error: 'Failed to resolve space.' }, { status: 500 })
    }

    try {
      if(/^dm-/i.test(String(channelSlug))){
        const {pairChannel}=await import('@/services/people')
        const id=user.collection==='users'?await pairChannel(payload,req.headers.get('host'),Number(user.id),spaceId,String(channelSlug)):null
        if(!id)return Response.json({error:'Private calls require both participants.'},{status:403})
        roomName='private:'+id
      }else{
      const memberships = await payload.find({
        collection: 'space-memberships',
        where: {
          and: [
            { user: { equals: user.id } },
            { space: { equals: spaceId } },
            { status: { equals: 'active' } },
          ],
        },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })

      if (!isSuperAdmin && memberships.docs.length === 0) {
        return Response.json(
          { error: 'You are not a member of this space.' },
          { status: 403 },
        )
      }
      }
    } catch {
      return Response.json({ error: 'Failed to verify space membership.' }, { status: 500 })
    }
  }

  // Generate LiveKit access token
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const userName = (user as any).name || (user as any).email || `user-${user.id}`

    const at = new AccessToken(apiKey, apiSecret, {
      identity: String(user.id),
      name: userName,
      ttl: '2h',
    })

    at.addGrant({
      room: roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: true,
    })

    const token = await at.toJwt()

    return Response.json({
      success: true,
      token,
      roomName,
      url: liveKitUrl,
      role: grantRole,
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate LiveKit token'
    return Response.json({ error: message }, { status: 500 })
  }
}
