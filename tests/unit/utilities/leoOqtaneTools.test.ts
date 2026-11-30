import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/services/SettingService', () => ({
  getSetting: vi.fn(async () => null),
  getSettings: vi.fn(async () => ({})),
  setSetting: vi.fn(async () => undefined),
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

  it('exports 3 consolidated Oqtane tools with valid schemas', () => {
    const names = OQTANE_TOOLS.map((t) => t.name)
    expect(names).toEqual(['manage_scheduled_jobs', 'manage_recycle_bin', 'manage_portal_ops'])
  })

  it('returns null for unrecognized tool names', async () => {
    const res = await executeOqtaneTool('not_an_oqtane_tool', createMockPayload(), {}, { tenantId: 1 })
    expect(res).toBeNull()
  })

  it('lists all 11 scheduled jobs via manage_scheduled_jobs', async () => {
    vi.mocked(getSettings).mockResolvedValueOnce({})
    const out = await executeOqtaneTool(
      'manage_scheduled_jobs',
      createMockPayload(),
      { action: 'list' },
      { tenantId: 1 },
    )
    expect(out).toContain('Scheduled Jobs (11):')
    expect(out).toContain('youtube-poll')
    expect(out).toContain('log-consolidate')
  })

  it('toggles a scheduled job enabled state', async () => {
    vi.mocked(getSetting).mockResolvedValueOnce(null)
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
})
