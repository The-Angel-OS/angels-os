import { it, expect, vi, afterEach } from 'vitest'
import { existsSync } from 'node:fs'
import { overviewCards, personalPulse, pulseHandler } from '@/services/connectedPulse'
import { eligible, matchesCopy, suitcase } from '@/services/suitcase'
import { signedUploadKey } from '@/services/uploadOwner'
import { placeContext } from '@/services/placeContext'
import { NAV_SECTIONS } from '@/app/[locale]/(dashboard)/dashboard/nav-config'
vi.mock('@/utilities/r2Client', () => ({
  getR2Client: vi.fn(),
  r2Bucket: () => 'test',
  r2PublicUrl: (s: string) => 'https://media/' + s,
}))
vi.mock('@/utilities/apiRateLimiter', () => ({ applyRateLimit: () => null }))
afterEach(() => vi.unstubAllEnvs())
const state = {
  personal: null,
  manager: false,
  admin: false,
  ops: { pending: 2, failures: 0 },
  drafts: 2,
  plans: 2,
  commerce: 'secret',
}
it('keeps overview private until membership or management is established', () => {
  expect(overviewCards(state)).toEqual([])
  const cards = overviewCards({
    ...state,
    personal: { space: 3, review: 4, entries: 2, latest: null },
  })
  expect(cards.map((c) => c.path)).toEqual(['my-nimue', 'guardian/field-notes', 'guardian/quests'])
  expect(JSON.stringify(cards)).not.toContain('secret')
  expect(overviewCards({ ...state, manager: true }).some((c) => c.path === 'ai-costs')).toBe(false)
  expect(overviewCards({ ...state, admin: true }).some((c) => c.path === 'ai-costs')).toBe(true)
})
it('routes every internal nav link to a dashboard page', () => {
  for (const i of NAV_SECTIONS.flatMap((s) => s.items)) {
    const path = i.href('').split('?')[0]
    if (!path.startsWith('/dashboard')) continue
    const file = path.replace(/guardian\/[^/]+$/, 'guardian/[tool]')
    expect(existsSync('src/app/[locale]/(dashboard)' + file + '/page.tsx'), path).toBe(true)
  }
})
it('rejects unsigned, oversized, mismatched and non-photo transfers', () => {
  vi.stubEnv('PAYLOAD_SECRET', 'unit-test-only')
  const f = {
    name: signedUploadKey('photo.jpg', 3, 5),
    bytes: 6,
    mime: 'image/jpeg',
    channel: 'photos',
    creator: 3,
  }
  expect(eligible(f, 3, 5)).toBe(true)
  for (const bad of [
    { creator: null },
    { mime: 'image/svg+xml' },
    { bytes: 99999999 },
    { name: 'legacy.jpg' },
    { channel: 'dm-3-leo' },
  ])
    expect(eligible({ ...f, ...bad } as typeof f, 3, 5)).toBe(false)
  expect(eligible(f, 3, 1)).toBe(false)
})
it('checks actual bytes and exact length', () => {
  const a = new TextEncoder().encode('photo')
  expect(matchesCopy(a, a, 5)).toBe(true)
  expect(matchesCopy(a, new TextEncoder().encode('other'), 5)).toBe(false)
  expect(matchesCopy(a, a, 4)).toBe(false)
})
it('refuses guests and cross-origin writes before storage access', async () => {
  expect((await suitcase({} as any)).status).toBe(401)
  expect((await pulseHandler({} as any)).status).toBe(401)
  expect(
    (
      await suitcase({
        user: { id: 3, collection: 'users' },
        headers: new Headers({
          host: 'www.spacesangels.com',
          origin: 'https://uap.spacesangels.com',
        }),
      } as any)
    ).status,
  ).toBe(403)
})
it('does not return data for revoked membership or an ambiguous channel', async () => {
  const query = vi
    .fn()
    .mockResolvedValueOnce({ rows: [] })
    .mockResolvedValueOnce({ rows: [{}, {}] })
  const payload = { db: { pool: { query } } } as any
  expect(await personalPulse(payload, 1, 3)).toBeNull()
  expect(await placeContext(payload, 3, 1, 2, 'general', [])).toBe('')
})
it('passes only numeric media ids to the scoped lookup', async () => {
  const query = vi
    .fn()
    .mockResolvedValue({ rows: [{ portal: 1, space: 2, channel: 5, selected: [9] }] })
  const result = await placeContext({ db: { pool: { query } } } as any, 3, 1, 2, 'general', [
    { mediaId: 9 },
    { mediaId: 9 },
    { mediaId: -1 },
  ])
  expect(query.mock.calls[0][1]).toEqual([3, 1, 2, 'general', [9]])
  expect(result).toContain('"selected":[9]')
})

import { getR2Client } from '@/utilities/r2Client'
import { getEarnReadiness } from '@/utilities/earnReadiness'
vi.mock('@/utilities/membershipPlans', () => ({
  getMembershipPlans: async () => [{ active: true }],
}))
vi.mock('@/utilities/billingMode', () => ({ getBillingMode: async () => 'platform-direct' }))
vi.mock('@/lib/payments/config', () => ({
  getConnectedSquareCredentials: async () => null,
  isSquareConfigured: () => true,
  isPayPalConfigured: () => false,
  getPlatformPayPalEnv: () => ({}),
  getPlatformSquareEnv: () => ({
    environment: process.env.TEST_MODE,
    locationId: 'test',
    webhookSignatureKey: process.env.TEST_WEBHOOK,
  }),
}))
it('never shows production readiness for a sandbox token or missing webhook', async () => {
  const db = { find: async () => ({ docs: [{ id: 5 }] }) } as any
  vi.stubEnv('TEST_MODE', 'sandbox')
  vi.stubEnv('TEST_WEBHOOK', 'yes')
  expect((await getEarnReadiness(db, { tenantId: 5 })).ready).toBe(false)
  vi.stubEnv('TEST_MODE', 'production')
  vi.stubEnv('TEST_WEBHOOK', '')
  expect((await getEarnReadiness(db, { tenantId: 5 })).ready).toBe(false)
  vi.stubEnv('TEST_WEBHOOK', 'yes')
  expect((await getEarnReadiness(db, { tenantId: 5 })).ready).toBe(true)
})
it.each(['preview', 'copy', 'damaged', 'repeat', 'undo'])(
  'handles %s using isolated storage and transactions',
  async (mode) => {
    vi.stubEnv('PAYLOAD_SECRET', 'test-only')
    const original = signedUploadKey('photo.jpg', 3, 8)
    const send = vi.fn(async (cmd: any) => {
      const key = cmd.input.Key
      return {
        ContentLength: 3,
        Body: {
          transformToByteArray: async () =>
            new TextEncoder().encode(mode === 'damaged' && key !== original ? 'bad' : 'abc'),
        },
      }
    })
    vi.mocked(getR2Client).mockReturnValue({ send } as any)
    const statements: string[] = []
    const tx = {
      release: vi.fn(),
      query: async (sql: string) => {
        statements.push(sql)
        let rows: unknown[] = []
        if (sql.includes('select t.id,t.domain'))
          rows = [{ id: 8, domain: 'demo.spacesangels.com' }, { id: 9 }]
        else if (sql.includes('select id from spaces s')) rows = [{ id: 88 }]
        else if (sql.includes('pristine') && ['repeat', 'undo'].includes(mode))
          rows = [{ id: 81, pristine: true, status: 'active' }]
        else if (sql.includes('creator,f.filename'))
          rows = [
            {
              creator: 3,
              name: original,
              bytes: 3,
              mime: 'image/jpeg',
              channel: 'photos',
              url: 'https://media/' + original,
            },
          ]
        else if (sql.includes('select id,visibility')) rows = [{ id: 99, visibility: 'private' }]
        else if (sql.includes('from space_memberships where'))
          rows = [{ user_id: 3, role: 'space_admin', status: 'active', tenant_id: 9 }]
        else if (sql.includes('from channels where'))
          rows = [{ id: 51, type: 'general', source: 'native', tenant_id: 9 }]
        else if (sql.includes('returning id')) rows = [{ id: 103 }]
        return { rows, rowCount: 1 }
      },
    }
    const payload = {
      find: async () => ({ docs: [8, 9].map((tenant) => ({ tenant, role: 'tenant_admin' })) }),
      findByID: async ({ id }: { id: number }) => ({ id, status: 'active' }),
      db: {
        pool: { query: async () => ({ rows: [{ id: 88, valid: true }] }), connect: async () => tx },
      },
    }
    const host = 'demo.spacesangels.com'
    const result = await suitcase({
      payload,
      user: { collection: 'users', id: 3 },
      headers: new Headers({
        host,
        origin: 'https://' + host,
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
      }),
      data: {
        site: 8,
        target: 9,
        file: 19,
        action: ['repeat', 'damaged'].includes(mode) ? 'copy' : mode,
      },
    } as any)
    expect(result.status).toBe(mode === 'damaged' ? 409 : 200)
    expect(statements.some((sql) => sql.includes('insert into media'))).toBe(mode === 'copy')
    expect(statements.some((sql) => sql.includes('update messages'))).toBe(mode === 'undo')
    expect(send).toHaveBeenCalledTimes(mode === 'damaged' ? 4 : mode === 'copy' ? 3 : 0)
    expect(tx.release).toHaveBeenCalled()
  },
)
