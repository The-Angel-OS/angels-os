import { describe, it, expect, vi, beforeEach } from 'vitest'

const ensure = vi.fn()
vi.mock('@/utilities/ensureTenantMembership', () => ({ ensureTenantMembership: ensure }))

import { joinTenantOnMembership } from '@/collections/Memberships/hooks/joinTenantOnMembership'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = (doc: any) => (joinTenantOnMembership as any)({ doc, req: { fake: true } })

describe('joinTenantOnMembership', () => {
  beforeEach(() => ensure.mockClear())

  it('enrolls an active member in the tenant, which is what gets them into the spaces', async () => {
    await run({ status: 'active', member: 143, tenant: 11 })
    expect(ensure).toHaveBeenCalledWith(143, 11, { fake: true })
  })

  it('accepts populated relationships, not just ids', async () => {
    await run({ status: 'trialing', member: { id: 7 }, tenant: { id: 5 } })
    expect(ensure).toHaveBeenCalledWith(7, 5, { fake: true })
  })

  it('does not enroll on a lapsed or unpaid membership', async () => {
    for (const status of ['canceled', 'past_due', 'incomplete']) {
      await run({ status, member: 143, tenant: 11 })
    }
    expect(ensure).not.toHaveBeenCalled()
  })

  it('skips an email-only member — there is no account to put in a room', async () => {
    await run({ status: 'active', member: null, tenant: 11, memberEmail: 'a@b.c' })
    expect(ensure).not.toHaveBeenCalled()
  })
})

import { canEnroll, enrollmentSpaces } from '@/utilities/enrollmentSpaces'
it('restricts portal-wide enrollment to public and community spaces and excludes personal and system spaces', () => {
  expect(enrollmentSpaces(5)).toEqual({
    and: [
      { tenant: { equals: 5 } },
      { slug: { not_equals: 'ai-bus' } },
      { visibility: { in: ['community', 'public'] } },
    ],
  })
  for (const visibility of ['private', 'invite_only', null, undefined])
    expect(canEnroll({ slug: 'team', visibility })).toBe(false)
  for (const slug of ['my-nimue-5-3', 'ai-bus'])
    expect(canEnroll({ slug, visibility: 'public' })).toBe(false)
  expect(canEnroll({ isSystem: true, visibility: 'public' })).toBe(false)
  expect(canEnroll({ slug: 'community', visibility: 'community' })).toBe(true)
  expect(canEnroll({ slug: 'welcome', visibility: 'public' })).toBe(true)
})

vi.mock('@/utilities/ensureTenantDefaults', () => ({
  ensureTenantDefaults: async () => ({ aiBusSpaceId: '1', errors: [] }),
}))
vi.mock('@/utilities/ensureSystemSpace', () => ({ resolveAiBusSpaceId: async () => 1 }))
vi.mock('@/utilities/ensurePageChannel', () => ({ reparentPageChannelsToAiBus: async () => 0 }))
import { verifyEndeavorOnboarding } from '@/utilities/verifyEndeavorOnboarding'
it('never backfills a private My Nimue or invite-only space on nightly onboarding', async () => {
  const create = vi.fn()
  const find = vi.fn(async ({ collection }: { collection: string }) => ({
    docs:
      collection === 'spaces'
        ? [
            { id: 1, slug: 'ai-bus', visibility: 'private', isSystem: true },
            { id: 2, slug: 'my-nimue-5-3', visibility: 'private' },
            { id: 3, slug: 'desk', visibility: 'invite_only' },
            { id: 4, slug: 'town', visibility: 'community' },
          ]
        : collection === 'tenant-memberships'
          ? [{ user: 9 }]
          : [],
  }))
  const report = await verifyEndeavorOnboarding({ find, create } as never, 5)
  expect(report.errors).toEqual([])
  expect(create).toHaveBeenCalledTimes(1)
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({ data: expect.objectContaining({ space: 4, user: 9, tenant: 5 }) }),
  )
})
