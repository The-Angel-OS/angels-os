import { describe, it, expect, vi, beforeEach } from 'vitest'

import {
  buildPageTree,
  computeSiblingNudge,
  computeSiblingReorder,
  flattenPageTree,
  wouldCreateCycle,
  type PageTreeItem,
} from '@/utilities/pageTree'

const mockCanManagePortal = vi.fn()
const mockResolveTenantFromHeaders = vi.fn()

vi.mock('@/utilities/canManagePortal', () => ({
  canManagePortal: (...args: unknown[]) => mockCanManagePortal(...args),
}))

vi.mock('@/utilities/resolveTenantFromHeaders', () => ({
  resolveTenantFromHeaders: (...args: unknown[]) => mockResolveTenantFromHeaders(...args),
}))

import { pageTreeUpdateHandler } from '@/endpoints/page-tree-ops'

function makeItem(overrides: Partial<PageTreeItem> & { id: number | string; slug: string }): PageTreeItem {
  return {
    title: overrides.slug,
    _status: 'published',
    showInNav: true,
    navLabel: null,
    navOrder: null,
    access: 'public',
    parent: null,
    updatedAt: '2026-11-30T00:00:00.000Z',
    ...overrides,
  }
}

describe('pageTree pure utilities', () => {
  it('builds a nested tree sorted by navOrder then display label', () => {
    const items: PageTreeItem[] = [
      makeItem({ id: 1, slug: 'home', title: 'Home', navOrder: 10 }),
      makeItem({ id: 2, slug: 'services', title: 'For Service Providers', navOrder: 20 }),
      makeItem({ id: 3, slug: 'booking', title: 'Bookings', parent: 2, navOrder: 20 }),
      makeItem({ id: 4, slug: 'crm', title: 'CRM', parent: 2, navOrder: 10 }),
      makeItem({ id: 5, slug: 'about', title: 'About', navOrder: null }),
    ]

    const tree = buildPageTree(items)
    expect(tree.map((n) => n.slug)).toEqual(['home', 'services', 'about'])
    expect(tree[1].children.map((c) => c.slug)).toEqual(['crm', 'booking'])
    expect(tree[1].children[0].depth).toBe(1)

    const flat = flattenPageTree(tree)
    expect(flat.map((n) => `${n.depth}:${n.slug}`)).toEqual([
      '0:home',
      '0:services',
      '1:crm',
      '1:booking',
      '0:about',
    ])
  })

  it('promotes orphaned children whose parent is missing to root safely', () => {
    const items: PageTreeItem[] = [
      makeItem({ id: 10, slug: 'orphan', title: 'Orphan', parent: 999 }),
    ]
    const tree = buildPageTree(items)
    expect(tree).toHaveLength(1)
    expect(tree[0].slug).toBe('orphan')
    expect(tree[0].depth).toBe(0)
  })

  it('detects self-parenting and multi-hop cycles', () => {
    const pages = [
      { id: 1, parent: null },
      { id: 2, parent: 1 },
      { id: 3, parent: 2 },
    ]

    expect(wouldCreateCycle(pages, 1, 1)).toBe(true)
    expect(wouldCreateCycle(pages, 1, 2)).toBe(true)
    expect(wouldCreateCycle(pages, 1, 3)).toBe(true)
    expect(wouldCreateCycle(pages, 3, 1)).toBe(false)
    expect(wouldCreateCycle(pages, 2, null)).toBe(false)
  })

  it('computes 10-stepped navOrder on drag reorder and nudge', () => {
    const siblings = [
      makeItem({ id: 1, slug: 'a', navOrder: 10 }),
      makeItem({ id: 2, slug: 'b', navOrder: 20 }),
      makeItem({ id: 3, slug: 'c', navOrder: 30 }),
    ]

    expect(computeSiblingReorder(siblings, 3, 1, 'before')).toEqual([
      { id: 3, navOrder: 10 },
      { id: 1, navOrder: 20 },
      { id: 2, navOrder: 30 },
    ])

    expect(computeSiblingNudge(siblings, 2, 'up')).toEqual([
      { id: 2, navOrder: 10 },
      { id: 1, navOrder: 20 },
      { id: 3, navOrder: 30 },
    ])

    expect(computeSiblingNudge(siblings, 1, 'up')).toEqual([])
    expect(computeSiblingNudge(siblings, 3, 'down')).toEqual([])
  })
})

describe('POST /api/page-tree-ops/update', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockResolveTenantFromHeaders.mockResolvedValue({ tenantId: 1 })
    mockCanManagePortal.mockResolvedValue(true)
  })

  function makeReq(
    body: unknown,
    opts: { user?: { id: number } | null; docs?: Array<Record<string, unknown>> } = {},
  ) {
    const docs = opts.docs ?? [
      { id: 10, slug: 'home', title: 'Home', parent: null, navOrder: 10, showInNav: true, access: 'public' },
      { id: 11, slug: 'services', title: 'Services', parent: null, navOrder: 20, showInNav: true, access: 'public' },
      { id: 12, slug: 'booking', title: 'Booking', parent: 11, navOrder: 10, showInNav: true, access: 'public' },
    ]
    const updateMock = vi.fn().mockImplementation(async ({ id, data }) => ({
      id,
      parent: data.parent ?? null,
      navOrder: data.navOrder ?? null,
      showInNav: data.showInNav ?? true,
      navLabel: data.navLabel ?? null,
      access: data.access ?? 'public',
    }))
    const findMock = vi.fn().mockResolvedValue({ docs })
    const req = {
      user: opts.user === undefined ? { id: 7 } : opts.user,
      json: async () => body,
      payload: {
        find: findMock,
        update: updateMock,
      },
    }
    return { req, findMock, updateMock }
  }

  it('returns 401 when unauthenticated', async () => {
    const { req } = makeReq({ id: 10, showInNav: false }, { user: null })
    const res = await pageTreeUpdateHandler(req as never)
    expect(res.status).toBe(401)
  })

  it('returns 403 when user is not a portal manager', async () => {
    mockCanManagePortal.mockResolvedValue(false)
    const { req } = makeReq({ id: 10, showInNav: false })
    const res = await pageTreeUpdateHandler(req as never)
    expect(res.status).toBe(403)
  })

  it('returns 404 when attempting to mutate a page outside the current tenant', async () => {
    const { req, updateMock } = makeReq({ id: 999, showInNav: false })
    const res = await pageTreeUpdateHandler(req as never)
    expect(res.status).toBe(404)
    expect(updateMock).not.toHaveBeenCalled()
  })

  it('rejects self-parenting and descendant cycles with 400', async () => {
    const { req: reqSelf, updateMock: u1 } = makeReq({ id: 11, parent: 11 })
    const resSelf = await pageTreeUpdateHandler(reqSelf as never)
    expect(resSelf.status).toBe(400)
    expect(u1).not.toHaveBeenCalled()

    const { req: reqCycle, updateMock: u2 } = makeReq({ id: 11, parent: 12 })
    const resCycle = await pageTreeUpdateHandler(reqCycle as never)
    expect(resCycle.status).toBe(400)
    expect(u2).not.toHaveBeenCalled()
  })

  it('rejects cross-tenant parent IDs and invalid access levels', async () => {
    const { req: reqCross } = makeReq({ id: 11, parent: 888 })
    expect((await pageTreeUpdateHandler(reqCross as never)).status).toBe(400)

    const { req: reqAccess } = makeReq({ id: 11, access: 'super_secret_hacker' })
    expect((await pageTreeUpdateHandler(reqAccess as never)).status).toBe(400)
  })

  it('applies atomic batch updates cleanly and ignores arbitrary extra fields', async () => {
    const { req, updateMock } = makeReq({
      updates: [
        { id: 12, parent: null, navOrder: 10, showInNav: false, access: 'members', navLabel: 'VIP Booking', slug: 'hacked' },
        { id: 11, navOrder: 20 },
      ],
    })
    const res = await pageTreeUpdateHandler(req as never)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.ok).toBe(true)
    expect(json.updatedCount).toBe(2)

    expect(updateMock).toHaveBeenCalledTimes(2)
    expect(updateMock.mock.calls[0][0].data).toEqual({
      parent: null,
      navOrder: 10,
      showInNav: false,
      access: 'members',
      navLabel: 'VIP Booking',
    })
    expect(updateMock.mock.calls[0][0].data.slug).toBeUndefined()
  })
})
