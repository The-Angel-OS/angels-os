// @vitest-environment jsdom
import React from 'react'
import { it, expect, vi, afterEach } from 'vitest'
import { render, fireEvent, screen, cleanup } from '@testing-library/react'
import { moveBranch, branchPatches } from '@/utilities/menuMove'
import { menuTargets, validShortcuts } from '@/utilities/menuTargets'
import { privateActor, allowedPortalTool, recheckTool } from '@/services/leoBoundary'
import { GuardianInbox } from '@/components/GuardianInbox'
import { FieldQuest } from '@/components/FieldQuest'
import {isLeoThread} from '@/utilities/privateChannel'
afterEach(() => {
  cleanup()
  localStorage.clear()
})
const pages = [1, 2, 3, 4].map((id) => ({
  id,
  title: 'P' + id,
  slug: 'p' + id,
  parent: id === 3 ? 1 : null,
  navOrder: id,
  navLabel: null,
  _status: 'published',
  showInNav: true,
  access: 'public',
  updatedAt: '',
}))
it('drags whole branches and never nests under a descendant', () => {
  expect(moveBranch(pages, '1', '3', 'inside')).toBeNull()
  const next = moveBranch(pages, '1', '2', 'inside')!
  expect(next[0].parent).toBe(2)
  expect(next[2].parent).toBe(1)
  expect(branchPatches(next, pages)).toEqual([{ id: 1, parent: null, navOrder: 1 }])
  expect(moveBranch(pages, '4', '1', 'before')![3].navOrder).toBe(1)
})
it('resolves only requested published tenant records with public access', async () => {
  const keys = validShortcuts(['posts:3', 'events:9', 'posts:3', 'products:8', '/bad', 2])
  const find = vi.fn(async ({ collection }) => ({
    docs:
      collection === 'events'
        ? []
        : [{ id: collection === 'posts' ? 3 : 8, title: 'A', slug: 'a' }],
  }))
  expect((await menuTargets({ find, findByID: async () => ({ slug: 'clearwater-cruisin' }) } as never, 5, keys)).map((x) => x.url)).toEqual([
    '/posts/a',
    '/products/a',
  ])
  for (const [arg] of find.mock.calls) {
    expect(arg.req.headers.get('x-tenant-id')).toBe('clearwater-cruisin')
    expect(arg.overrideAccess).toBe(false)
    expect(arg.where.and[0].tenant.equals).toBe(5)
  }
})
it('separates archived Leo channels from person to person DMs',()=>{
 expect(isLeoThread('dm-3-leo')).toBe(true)
 expect(isLeoThread('dm-3-5')).toBe(false)
})
it('rejects mismatched owners, spaces, membership and cross-portal tools', async () => {
  const query = vi
    .fn()
    .mockResolvedValueOnce({ rows: [{ id: 5, role: 'tenant_admin', slug: 'harbor' }] })
    .mockResolvedValueOnce({ rows: [] })
  const p = { db: { pool: { query } } } as never
  expect(await privateActor(p, 'harbor.site', 3, 11, 'dm-5-leo')).toBeNull()
  expect(await privateActor(p, 'harbor.site', 3, 11, 'dm-3-leo')).toBeNull()
  expect(query.mock.calls[1][1]).toEqual([5, 11, 'dm-3-leo', 3])
  expect(
    await recheckTool(p, 5, 3, 11, 'dm-3-leo', 'query_posts', {
      where: { tenantSlug: 'elsewhere' },
    }),
  ).toBe(false)
  query.mockResolvedValueOnce({ rows: [{}] }).mockResolvedValueOnce({ rows: [] })
  expect(await recheckTool(p, 5, 3, 11, 'dm-3-leo', 'query_posts', {})).toBe(false)
  expect(allowedPortalTool('query_sql', 'tenant_admin')).toBe(false)
  expect(allowedPortalTool('create_post', 'tenant_member')).toBe(false)
  expect(allowedPortalTool('query_media', 'tenant_admin')).toBe(true)
})
const click = (s: string) => fireEvent.click(screen.getByText(s))
it('confirms personal review only in the current scope and count', () => {
  const card = (scope: string, count: number) => (
    <GuardianInbox
      items={[{ task: 'Check', count, path: 'posts', evidence: 'drafts' }]}
      scope={scope}
      origin=""
      mobile={false}
      focus={() => {}}
    />
  )
  const { rerender } = render(card('one', 1))
  click('Mark reviewed')
  click('Confirm reviewed')
  expect(screen.getByText(/Reviewed · Undo/)).toBeTruthy()
  rerender(card('one', 2))
  expect(screen.getByText('Mark reviewed')).toBeTruthy()
  rerender(card('two', 1))
  expect(screen.getByText('Mark reviewed')).toBeTruthy()
})
it('finishes a local field quest and resumes without any network writes', () => {
  const req = vi.spyOn(globalThis, 'fetch')
  const view = render(<FieldQuest owner="3" />)
  click('Start or resume')
  for (let i = 0; i < 3; i++) {
    fireEvent.change(screen.getByLabelText('Field note'), { target: { value: 'A local note' } })
    click('Save note and finish challenge')
  }
  view.unmount()
  render(<FieldQuest owner="3" />)
  click('Start or resume')
  expect(screen.getByText(/Local badge/)).toBeTruthy()
  expect(req).not.toHaveBeenCalled()
  req.mockRestore()
})

it('shares only a step count on explicit account save',async()=>{
  const request=vi.spyOn(globalThis,'fetch').mockResolvedValueOnce(Response.json({value:null}))
    .mockResolvedValueOnce(Response.json({doc:{value:{completed:1}}}))
  try{
    render(<FieldQuest owner="53"/>)
    click('Start or resume')
    fireEvent.change(screen.getByLabelText('Field note'),{target:{value:'Private note on device'}})
    click('Save note and finish challenge')
    expect(request).not.toHaveBeenCalled()
    click('Save progress')
    await screen.findByText(/Progress saved to your account/)
    expect(request.mock.calls[1][1]?.body).toBe(JSON.stringify({value:{completed:1}}))
  }finally{request.mockRestore()}
})
