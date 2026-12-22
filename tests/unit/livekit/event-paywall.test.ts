import { describe, expect, it, vi } from 'vitest'
import { evaluateEventLiveKitAccess } from '@/endpoints/livekit-token'

describe('LiveKit Event Paywall Gate (evaluateEventLiveKitAccess)', () => {
  it('blocks cancelled events even for hosts', () => {
    const res = evaluateEventLiveKitAccess({
      eventStatus: 'cancelled',
      isPaidEvent: true,
      isHostOrManager: true,
      hasActiveRegistration: true,
    })
    expect(res.allowed).toBe(false)
    expect(res.statusCode).toBe(400)
  })

  it('grants host access to event host, portal manager, or super_admin without registration', () => {
    const res = evaluateEventLiveKitAccess({
      eventStatus: 'live',
      isPaidEvent: true,
      isHostOrManager: true,
      hasActiveRegistration: false,
    })
    expect(res.allowed).toBe(true)
    expect(res.statusCode).toBe(200)
    expect(res.role).toBe('host')
  })

  it('returns 402 Payment Required for unpaid attendee on a paid event', () => {
    const res = evaluateEventLiveKitAccess({
      eventStatus: 'upcoming',
      isPaidEvent: true,
      isHostOrManager: false,
      hasActiveRegistration: false,
    })
    expect(res.allowed).toBe(false)
    expect(res.statusCode).toBe(402)
    expect(res.requiresTicket).toBe(true)
  })

  it('grants attendee access on a paid event when EventRegistration is confirmed', () => {
    const res = evaluateEventLiveKitAccess({
      eventStatus: 'live',
      isPaidEvent: true,
      isHostOrManager: false,
      hasActiveRegistration: true,
    })
    expect(res.allowed).toBe(true)
    expect(res.statusCode).toBe(200)
    expect(res.role).toBe('attendee')
  })

  it('returns 403 Forbidden for unregistered user on a free event', () => {
    const res = evaluateEventLiveKitAccess({
      eventStatus: 'live',
      isPaidEvent: false,
      isHostOrManager: false,
      hasActiveRegistration: false,
    })
    expect(res.allowed).toBe(false)
    expect(res.statusCode).toBe(403)
    expect(res.requiresRegistration).toBe(true)
  })
})

// Pure scheduling rules must never initialize the CMS or a real database.
vi.mock('@payload-config', () => ({ default: {} }))
