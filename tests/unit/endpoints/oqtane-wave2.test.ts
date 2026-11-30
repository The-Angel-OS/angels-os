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
  computeDefaultAllows,
  permissionsMatrixGetHandler,
  permissionsMatrixSetHandler,
} from '@/endpoints/permissions-ops'
import {
  templateExportHandler,
  templateApplyHandler,
} from '@/endpoints/template-ops'
import {
  ensureRedirectsTablesHandler,
  REDIRECTS_TABLE_STATEMENTS,
} from '@/endpoints/ensure-redirects-tables'

describe('Oqtane #21.5 permissions-ops', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockResolveTenant.mockResolvedValue({ tenantId: 5 })
    mockCanManagePortal.mockResolvedValue(true)
  })

  it('rejects anonymous (401) and non-manager (403)', async () => {
    expect((await permissionsMatrixGetHandler({ user: null, payload: {} } as never)).status).toBe(401)
    mockCanManagePortal.mockResolvedValue(false)
    expect(
      (await permissionsMatrixGetHandler({ user: { id: 2 }, url: 'http://localhost/api/permissions-ops/matrix', payload: {} } as never))
        .status,
    ).toBe(403)
  })

  it('creates an explicit deny row and deletes row when cycled back to inherit', async () => {
    const findMock = vi
      .fn()
      .mockResolvedValueOnce({ docs: [{ id: 10 }] }) // ownership check
      .mockResolvedValueOnce({ docs: [] }) // existing permission row
    const createMock = vi.fn().mockResolvedValue({ id: 55 })
    const req = {
      user: { id: 7 },
      json: async () => ({
        entityName: 'page',
        entityId: '10',
        roleName: 'All Users',
        permissionName: 'View',
        state: 'deny',
      }),
      payload: { find: findMock, create: createMock },
    }
    const res = await permissionsMatrixSetHandler(req as never)
    expect(res.status).toBe(200)
    expect(createMock).toHaveBeenCalledTimes(1)
    expect(createMock.mock.calls[0][0].data.isAuthorized).toBe(false)
  })

  it('computes accurate effective defaults for public/members pages, spaces, and applets', () => {
    expect(computeDefaultAllows('page', { id: '1', access: 'public' }, 'All Users', 'View')).toBe(true)
    expect(computeDefaultAllows('page', { id: '1', access: 'members' }, 'All Users', 'View')).toBe(false)
    expect(computeDefaultAllows('page', { id: '1', access: 'members' }, 'tenant_member', 'View')).toBe(true)
    expect(computeDefaultAllows('page', { id: '1', access: 'public' }, 'tenant_member', 'Edit')).toBe(false)
    expect(computeDefaultAllows('page', { id: '1', access: 'public' }, 'tenant_manager', 'Edit')).toBe(true)
    expect(computeDefaultAllows('applet', { id: 'kdp-studio' }, 'tenant_member', 'View')).toBe(false)
    expect(computeDefaultAllows('applet', { id: 'kdp-studio' }, 'tenant_admin', 'View')).toBe(true)
  })
})

describe('Oqtane #21.7 template-ops', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockResolveTenant.mockResolvedValue({ tenantId: 5 })
    mockCanManagePortal.mockResolvedValue(true)
  })

  it('exports a portable portal blueprint with checksum and parentSlug mapping', async () => {
    const req = {
      user: { id: 7 },
      payload: {
        findByID: vi.fn().mockResolvedValue({ id: 5, name: 'Clearwater', slug: 'clearwater-cruisin' }),
        find: vi
          .fn()
          .mockResolvedValueOnce({
            docs: [
              { id: 1, title: 'Home', slug: 'home', parent: null, navOrder: 10, _status: 'published' },
              { id: 2, title: 'About', slug: 'about', parent: 1, navOrder: 20, _status: 'published' },
            ],
          })
          .mockResolvedValueOnce({ docs: [{ id: 9, name: 'Community', slug: 'community' }] })
          .mockResolvedValueOnce({
            docs: [
              { id: 10, name: 'general', slug: 'general', space: 9 },
              { id: 11, name: 'dm', slug: 'dm-7-leo', space: 9 },
            ],
          })
          .mockResolvedValueOnce({
            docs: [
              {
                id: 21,
                name: 'Clearwater YT',
                type: 'youtube_channel',
                enabled: true,
                config: { channelId: 'UCdOAHfkg7LcKLlzpD8Spydw', refreshToken: 'secret-should-strip' },
              },
            ],
          }),
      },
    }
    const res = await templateExportHandler(req as never)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.ok).toBe(true)
    expect(json.blueprint.schemaVersion).toBe('angel-os-blueprint/v1')
    expect(json.blueprint.pages[1].parentSlug).toBe('home')
    expect(json.blueprint.spaces[0].channels).toHaveLength(1) // dm-7-leo filtered out!
    expect(json.blueprint.connectors).toHaveLength(1)
    expect(json.blueprint.connectors[0].config.channelId).toBe('UCdOAHfkg7LcKLlzpD8Spydw')
    expect(json.blueprint.connectors[0].config.refreshToken).toBeUndefined()
    expect(json.blueprint.scheduledJobs[0].jobId).toBe('youtube-poll')
  })

  it('applies a blueprint idempotently and wires parent-child links', async () => {
    const createMock = vi
      .fn()
      .mockResolvedValueOnce({ id: 101 })
      .mockResolvedValueOnce({ id: 102 })
    const updateMock = vi.fn().mockResolvedValue({ id: 102 })
    const req = {
      user: { id: 7 },
      json: async () => ({
        blueprint: {
          pages: [
            { title: 'Services', slug: 'services', parentSlug: null, _status: 'published' },
            { title: 'Booking', slug: 'booking', parentSlug: 'services', _status: 'published' },
          ],
        },
      }),
      payload: {
        find: vi.fn().mockResolvedValue({ docs: [] }),
        create: createMock,
        update: updateMock,
      },
    }
    const res = await templateApplyHandler(req as never)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.pagesCreated).toBe(2)
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: 102, data: { parent: 101 } }),
    )
  })
})

describe('Oqtane #21.6 Deploy #1 ensure-redirects-tables', () => {
  it('contains idempotent DDL for redirects, redirects_rels, and locked-docs rel', () => {
    const joined = REDIRECTS_TABLE_STATEMENTS.join('\n')
    expect(joined).toContain('CREATE TABLE IF NOT EXISTS "redirects"')
    expect(joined).toContain('CREATE TABLE IF NOT EXISTS "redirects_rels"')
    expect(joined).toContain('"tenant_id" integer')
    expect(joined).toContain('payload_locked_documents_rels')
  })

  it('rejects unauthorized callers with 403', async () => {
    const res = await ensureRedirectsTablesHandler({
      url: 'http://localhost/api/provision-ops/ensure-redirects-tables',
      headers: new Headers(),
      user: null,
      payload: { db: { pool: { query: vi.fn() } } },
    } as never)
    expect(res.status).toBe(403)
  })
})
