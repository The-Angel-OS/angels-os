import { describe, it, expect, vi, beforeEach } from 'vitest'

import {
  buildRecycleBinEntry,
  sanitizeDocForRestore,
} from '@/utilities/recycleBin'

const mockCanManagePortal = vi.fn()
const mockResolveTenant = vi.fn()
const mockGetSetting = vi.fn()
const mockDeleteSetting = vi.fn()

vi.mock('@/utilities/canManagePortal', () => ({
  canManagePortal: (...args: unknown[]) => mockCanManagePortal(...args),
}))

vi.mock('@/utilities/resolveTenantFromHeaders', () => ({
  resolveTenantFromHeaders: (...args: unknown[]) => mockResolveTenant(...args),
}))

vi.mock('@/services/SettingService', () => ({
  getSetting: (...args: unknown[]) => mockGetSetting(...args),
  deleteSetting: (...args: unknown[]) => mockDeleteSetting(...args),
  setSetting: vi.fn(),
}))

import {
  recycleBinListHandler,
  recycleBinRestoreHandler,
  recycleBinPurgeHandler,
} from '@/endpoints/recycle-bin-ops'

describe('recycleBin pure utilities (#21.4)', () => {
  it('strips system fields, pins tenant, and suffixes colliding slugs on restore', () => {
    const sanitized = sanitizeDocForRestore(
      {
        id: 99,
        title: 'Deleted Landing Page',
        slug: 'promo',
        tenant: 42,
        createdAt: '2026-01-01',
        updatedAt: '2026-01-02',
        layout: [{ blockType: 'content' }],
      },
      7,
      { slugSuffix: 'restored-ab12' },
    )

    expect(sanitized.id).toBeUndefined()
    expect(sanitized.createdAt).toBeUndefined()
    expect(sanitized.updatedAt).toBeUndefined()
    expect(sanitized.tenant).toBe(7)
    expect(sanitized.slug).toBe('promo-restored-ab12')
    expect(sanitized.title).toBe('Deleted Landing Page')
  })

  it('builds a valid RecycleBinEntry snapshot', () => {
    const entry = buildRecycleBinEntry('pages', { id: 15, title: 'About Us', slug: 'about' }, 5, 'owner@test.com')
    expect(entry.collection).toBe('pages')
    expect(entry.originalId).toBe(15)
    expect(entry.title).toBe('About Us')
    expect(entry.slug).toBe('about')
    expect(entry.tenantId).toBe(5)
    expect(entry.trashId).toMatch(/^pages:15:/)
  })
})

describe('recycle-bin-ops endpoints (#21.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockResolveTenant.mockResolvedValue({ tenantId: 5 })
    mockCanManagePortal.mockResolvedValue(true)
  })

  it('returns 401 for anonymous and 403 for non-managers', async () => {
    expect((await recycleBinListHandler({ user: null, payload: {} } as never)).status).toBe(401)
    mockCanManagePortal.mockResolvedValue(false)
    expect(
      (await recycleBinListHandler({ user: { id: 2 }, url: 'http://localhost/api/recycle-bin-ops/list', payload: {} } as never))
        .status,
    ).toBe(403)
  })

  it('restores a deleted page with collision-safe slug and removes snapshot', async () => {
    const entry = buildRecycleBinEntry(
      'pages',
      { id: 88, title: 'Pricing', slug: 'pricing', tenant: 5, _status: 'published' },
      5,
      'owner@test.com',
    )
    mockGetSetting.mockResolvedValue(JSON.stringify(entry))

    const findMock = vi.fn().mockResolvedValue({ docs: [{ id: 101 }] }) // simulate slug collision
    const createMock = vi.fn().mockImplementation(async ({ data }) => ({
      id: 205,
      slug: data.slug,
      title: data.title,
    }))

    const req = {
      user: { id: 7 },
      json: async () => ({ trashId: entry.trashId }),
      payload: { find: findMock, create: createMock },
    }

    const res = await recycleBinRestoreHandler(req as never)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.ok).toBe(true)
    expect(json.restoredId).toBe(205)
    expect(json.slug).toMatch(/^pricing-restored-/)
    expect(json.adminUrl).toBe('/admin/collections/pages/205')
    expect(mockDeleteSetting).toHaveBeenCalledTimes(1)
  })

  it('returns 404 when attempting to restore or purge an item not in this tenant bin', async () => {
    mockGetSetting.mockResolvedValue(undefined)
    const req = {
      user: { id: 7 },
      json: async () => ({ trashId: 'pages:999:abc' }),
      payload: {},
    }
    expect((await recycleBinRestoreHandler(req as never)).status).toBe(404)
    expect((await recycleBinPurgeHandler(req as never)).status).toBe(404)
  })
})
