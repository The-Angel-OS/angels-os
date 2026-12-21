vi.mock('@payload-config', () => ({ default: {} }))
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/services/SettingService', () => ({
  getSetting: vi.fn(async () => null),
  getSettings: vi.fn(async () => ({})),
  setSetting: vi.fn(async () => undefined),
  getJsonSetting: vi.fn(async () => null),
  setJsonSetting: vi.fn(async () => undefined),
}))

const mockSendEmail = vi.fn(async () => undefined)
vi.mock('@/utilities/resolveEmailSender', () => ({
  resolveEmailSender: vi.fn(async () => ({
    sendEmail: mockSendEmail,
    provider: 'resend-test',
  })),
}))

vi.mock('@/utilities/recycleBin', async () => {
  const actual = await vi.importActual<typeof import('@/utilities/recycleBin')>('@/utilities/recycleBin')
  return {
    ...actual,
    listRecycleBinEntries: vi.fn(async () => []),
    getRecycleBinEntry: vi.fn(async () => null),
    deleteRecycleBinEntry: vi.fn(async () => undefined),
  }
})

import { OQTANE_TOOLS, executeOqtaneTool } from '@/utilities/leoOqtaneTools'
import { getSetting, getSettings, setSetting } from '@/services/SettingService'
import { listRecycleBinEntries, getRecycleBinEntry, deleteRecycleBinEntry } from '@/utilities/recycleBin'

function createMockPayload() {
  return {
    find: vi.fn(async () => ({ docs: [], totalDocs: 0 })),
    findByID: vi.fn(async () => ({ id: 1, name: 'Test Portal' })),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ id: 42, ...data })),
    update: vi.fn(async ({ id, data }: { id: unknown; data: Record<string, unknown> }) => ({ id, ...data })),
    delete: vi.fn(async () => ({ id: 1 })),
    count: vi.fn(async () => ({ totalDocs: 3 })),
  } as never
}

describe('leoOqtaneTools', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('exports all 10 consolidated Oqtane & outreach tools with valid schemas', () => {
    const names = OQTANE_TOOLS.map((t) => t.name)
    expect(names).toEqual([
      'manage_scheduled_jobs',
      'manage_revisions',
      'manage_recycle_bin',
      'manage_portal_ops',
      'manage_youtube_thumbnails',
      'broadcast_to_members',
      'compile_photoblog',
      'manage_video_harvester',
      'emit_client_directive',
      'trace_clip_origin',
    ])
  })

  it('returns null for unrecognized tool names', async () => {
    const res = await executeOqtaneTool('not_an_oqtane_tool', createMockPayload(), {}, { tenantId: 1 })
    expect(res).toBeNull()
  })

  it('lists all scheduled jobs via manage_scheduled_jobs', async () => {
    vi.mocked(getSettings).mockResolvedValueOnce({})
    const out = await executeOqtaneTool(
      'manage_scheduled_jobs',
      createMockPayload(),
      { action: 'list' },
      { tenantId: 1 },
    )
    expect(out).toMatch(/Scheduled Jobs \(\d+\):/)
    expect(out).toContain('youtube-poll')
    expect(out).toContain('log-consolidate')
  })

  it('toggles a scheduled job enabled state', async () => {
    vi.mocked(getSetting).mockResolvedValueOnce(undefined)
    const out = await executeOqtaneTool(
      'manage_scheduled_jobs',
      createMockPayload(),
      { action: 'toggle', jobId: 'youtube-poll', enabled: false },
      { tenantId: 1 },
    )
    expect(out).toContain('youtube-poll')
    expect(out).toContain('Paused')
    expect(setSetting).toHaveBeenCalledTimes(1)
  })

  it('lists and restores a Recycle Bin item', async () => {
    const sampleEntry = {
      tenantId: 1,
      trashId: 'pages:12:100',
      collection: 'pages' as const,
      originalId: '12',
      title: 'Old About Page',
      slug: 'old-about',
      deletedAt: '2026-11-30T12:00:00.000Z',
      deletedBy: 'Captain',
      doc: { title: 'Old About Page', slug: 'old-about' },
    }
    vi.mocked(listRecycleBinEntries).mockResolvedValueOnce([sampleEntry])
    const payload = createMockPayload()
    const listed = await executeOqtaneTool(
      'manage_recycle_bin',
      payload,
      { action: 'list' },
      { tenantId: 1 },
    )
    expect(listed).toContain('Old About Page')
    expect(listed).toContain('pages:12:100')

    vi.mocked(getRecycleBinEntry).mockResolvedValueOnce(sampleEntry)
    const restored = await executeOqtaneTool(
      'manage_recycle_bin',
      payload,
      { action: 'restore', trashId: 'pages:12:100' },
      { tenantId: 1 },
    )
    expect(restored).toContain('Restored **Old About Page**')
    expect(deleteRecycleBinEntry).toHaveBeenCalledWith(payload, 1, 'pages:12:100')
  })

  it('creates a redirect and sets a permission rule via manage_portal_ops', async () => {
    const payload = createMockPayload()
    const created = await executeOqtaneTool(
      'manage_portal_ops',
      payload,
      { action: 'create_redirect', from: '/old-boat', toUrl: '/fleet' },
      { tenantId: 1 },
    )
    expect(created).toContain('/old-boat')
    expect(created).toContain('/fleet')

    const perm = await executeOqtaneTool(
      'manage_portal_ops',
      payload,
      {
        action: 'set_permission',
        entityName: 'page',
        entityId: '10',
        roleName: 'All Users',
        permissionName: 'View',
        state: 'allow',
      },
      { tenantId: 1 },
    )
    expect(perm).toContain('ALLOW')
    expect(perm).toContain('All Users')
  })

  it('returns a Site Blueprint summary', async () => {
    const payload = createMockPayload()
    const out = await executeOqtaneTool(
      'manage_portal_ops',
      payload,
      { action: 'blueprint_summary' },
      { tenantId: 1 },
    )
    expect(out).toContain('Portal Blueprint Ready')
    expect(out).toContain('3 pages')
    expect(out).toContain('3 connectors')
  })

  it('nests a page under a parent and rejects circular hierarchy via nest_page', async () => {
    const payload = createMockPayload() as unknown as {
      find: ReturnType<typeof vi.fn>
      update: ReturnType<typeof vi.fn>
    }
    payload.find.mockResolvedValue({
      docs: [
        { id: 10, title: 'About', slug: 'about', parent: null },
        { id: 11, title: 'Contact', slug: 'contact', parent: null },
      ],
      totalDocs: 2,
    })

    const nested = await executeOqtaneTool(
      'manage_portal_ops',
      payload as never,
      { action: 'nest_page', page: 'contact', parentPage: 'about', navLabel: 'Reach Us' },
      { tenantId: 1 },
    )
    expect(nested).toContain('nested under **About**')
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'pages',
        id: 11,
        data: expect.objectContaining({ parent: 10, navLabel: 'Reach Us' }),
      }),
    )

    // Self-parenting cycle rejected
    const cycle = await executeOqtaneTool(
      'manage_portal_ops',
      payload as never,
      { action: 'nest_page', page: 'about', parentPage: 'about' },
      { tenantId: 1 },
    )
    expect(cycle).toContain('circular menu hierarchy')
  })

  it('reorders navigation pages cleanly via reorder_menu', async () => {
    const payload = createMockPayload() as unknown as {
      find: ReturnType<typeof vi.fn>
      update: ReturnType<typeof vi.fn>
    }
    payload.find.mockResolvedValue({
      docs: [
        { id: 1, title: 'Home', slug: 'home' },
        { id: 2, title: 'Shows', slug: 'shows' },
        { id: 3, title: 'Contact', slug: 'contact' },
      ],
      totalDocs: 3,
    })

    const out = await executeOqtaneTool(
      'manage_portal_ops',
      payload as never,
      { action: 'reorder_menu', orderedPages: ['Home', 'Contact', 'Shows'] },
      { tenantId: 1 },
    )
    expect(out).toContain('Reordered 3 menu page(s)')
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'pages', id: 1, data: { navOrder: 10 } }),
    )
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'pages', id: 3, data: { navOrder: 20 } }),
    )
    expect(payload.update).toHaveBeenCalledWith(
      expect.objectContaining({ collection: 'pages', id: 2, data: { navOrder: 30 } }),
    )
  })

  it('previews, enforces confirmation, and sends member broadcasts via broadcast_to_members', async () => {
    const payload = createMockPayload() as unknown as {
      find: ReturnType<typeof vi.fn>
      create: ReturnType<typeof vi.fn>
    }
    payload.find.mockImplementation(async ({ collection }: { collection: string }) => {
      if (collection === 'tenant-memberships') {
        return {
          docs: [
            { user: { email: 'alice@example.com', name: 'Alice' } },
            { user: { email: 'bob@example.com', name: 'Bob' } },
            { user: { email: 'leo@spacesangels.com', name: 'LEO', isSystemUser: true } },
            { user: { email: 'alice@example.com', name: 'Alice Duplicate' } },
          ],
          totalDocs: 4,
        }
      }
      if (collection === 'spaces') {
        return { docs: [{ id: 18, name: 'Main Space', slug: 'main' }], totalDocs: 1 }
      }
      return { docs: [], totalDocs: 0 }
    })

    const preview = await executeOqtaneTool(
      'broadcast_to_members',
      payload as never,
      {
        action: 'preview',
        audience: 'all_members',
        subject: 'Ship Update',
        body: 'New features are live!',
      },
      { tenantId: 1, userId: 3 },
    )
    expect(preview).toContain('Broadcast Draft Preview')
    expect(preview).toContain('**2** recipients')
    expect(preview).toContain('alice@example.com')
    expect(preview).not.toContain('leo@spacesangels.com')
    expect(mockSendEmail).not.toHaveBeenCalled()

    // Send without confirmation is refused
    const refused = await executeOqtaneTool(
      'broadcast_to_members',
      payload as never,
      {
        action: 'send',
        audience: 'all_members',
        subject: 'Ship Update',
        body: 'New features are live!',
      },
      { tenantId: 1, userId: 3 },
    )
    expect(refused).toContain('Refused to send without `confirmed: true`')
    expect(mockSendEmail).not.toHaveBeenCalled()

    // Confirmed send delivers emails + mirrors to space #announcements
    const sent = await executeOqtaneTool(
      'broadcast_to_members',
      payload as never,
      {
        action: 'send',
        audience: 'all_members',
        subject: 'Ship Update',
        body: 'New features are live!',
        alsoPostToSpace: true,
        confirmed: true,
      },
      { tenantId: 1, userId: 3 },
    )
    expect(sent).toContain('Broadcast Delivered')
    expect(sent).toContain('**2/2** sent')
    expect(sent).toContain('#announcements')
    expect(mockSendEmail).toHaveBeenCalledTimes(2)
  })
})
