import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockCanManagePortal = vi.fn()
const mockResolveTenant = vi.fn()

vi.mock('@/utilities/canManagePortal', () => ({
  canManagePortal: (...args: unknown[]) => mockCanManagePortal(...args),
}))

vi.mock('@/utilities/resolveTenantFromHeaders', () => ({
  resolveTenantFromHeaders: (...args: unknown[]) => mockResolveTenant(...args),
}))

import {
  isValidRedirectTarget,
  normalizeRedirectFrom,
  redirectsCreateHandler,
  redirectsDeleteHandler,
  redirectsListHandler,
} from '@/endpoints/redirects-ops'
import { resolveRedirect } from '@/utilities/resolveRedirect'

describe('Oqtane #21.6 redirects-ops & resolveRedirect', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockResolveTenant.mockResolvedValue({ tenantId: 5 })
    mockCanManagePortal.mockResolvedValue(true)
  })

  it('normalizes incoming paths and blocks unsafe schemes', () => {
    expect(normalizeRedirectFrom('old-page/')).toBe('/old-page')
    expect(normalizeRedirectFrom('//evil.com')).toBeNull()
    expect(isValidRedirectTarget('/about')).toBe(true)
    expect(isValidRedirectTarget('https://spacesangels.com/about')).toBe(true)
    expect(isValidRedirectTarget('javascript:alert(1)')).toBe(false)
    expect(isValidRedirectTarget('//evil.com')).toBe(false)
  })

  it('enforces 401/403 and creates tenant-scoped 301 redirect via official plugin shape', async () => {
    expect((await redirectsListHandler({ user: null, payload: {} } as never)).status).toBe(401)
    mockCanManagePortal.mockResolvedValue(false)
    expect((await redirectsListHandler({ user: { id: 3 }, payload: {} } as never)).status).toBe(403)

    mockCanManagePortal.mockResolvedValue(true)
    const createMock = vi.fn().mockResolvedValue({ id: 77, from: '/legacy', type: '301', to: { type: 'custom', url: '/new-home' } })
    const req = {
      user: { id: 7 },
      json: async () => ({ from: 'legacy/', toUrl: '/new-home', type: '301' }),
      payload: {
        find: vi.fn().mockResolvedValue({ docs: [] }),
        create: createMock,
      },
    }
    const res = await redirectsCreateHandler(req as never)
    expect(res.status).toBe(200)
    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'redirects',
        data: {
          tenant: 5,
          from: '/legacy',
          type: '301',
          to: { type: 'custom', url: '/new-home' },
        },
      }),
    )
  })

  it('prevents cross-tenant delete (404)', async () => {
    const req = {
      user: { id: 7 },
      json: async () => ({ id: 999 }),
      payload: { find: vi.fn().mockResolvedValue({ docs: [] }), delete: vi.fn() },
    }
    expect((await redirectsDeleteHandler(req as never)).status).toBe(404)
  })

  it('resolves both custom URL and reference redirects in resolveRedirect', async () => {
    const customPayload = {
      find: vi.fn().mockResolvedValue({
        docs: [{ from: '/old', to: { type: 'custom', url: '/new' } }],
      }),
    }
    expect(await resolveRedirect(customPayload as never, 5, '/old/')).toBe('/new')

    const refPayload = {
      find: vi.fn().mockResolvedValue({
        docs: [{ from: '/blog-old', to: { type: 'reference', reference: { relationTo: 'posts', value: { slug: 'launch' } } } }],
      }),
    }
    expect(await resolveRedirect(refPayload as never, 5, '/blog-old')).toBe('/posts/launch')
  })
})
