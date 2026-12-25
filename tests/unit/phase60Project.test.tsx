// @vitest-environment jsdom
import React from 'react'
import { it, expect, vi } from 'vitest'
import { render, fireEvent, screen } from '@testing-library/react'
import { Shelf, parseProject } from '@/components/shop/Moments'
import { leoReadScope } from '@/services/leoBoundary'
import type { Payload } from 'payload'
it('restricts admin Leo reads to the host, space and user even with stale refs', async () => {
  const query = vi
    .fn()
    .mockResolvedValueOnce({ rows: [{ id: 5, slug: 'test', role: 'tenant_admin' }] })
    .mockResolvedValueOnce({ rows: [{ space_id: 18 }] })
    .mockResolvedValueOnce({ rows: [{ id: 79 }] })
  const payload = { db: { pool: { query } } } as unknown as Payload
  const result = await leoReadScope(payload, 'test.site', 3, true)
  expect(result.or).toHaveLength(2)
  expect(result.or?.[1]).toEqual({
    and: [
      { tenant: { equals: 5 } },
      { space: { equals: 18 } },
      { channel: { equals: 'dm-3-leo' } },
    ],
  })
  expect((await leoReadScope(payload, null, 3, true)).or).toHaveLength(1)
  expect(await leoReadScope(payload, 'wrong.site', 3, false)).toEqual({ id: { exists: false } })
})
it('saves, orders and finishes a private project with verified sources', async () => {
  const items = [1, 2].map((post) => ({
    post,
    video: 'abcdefghij' + post,
    seconds: post,
    name: 'Dog ' + post,
    collection: 'Dogs',
  }))
  let draft: any
  const request = async (url: string, init?: RequestInit) => {
    if (url.includes('/me?')) return Response.json({ user: { id: 3 } })
    if (url.includes('/posts?'))
      return Response.json({
        docs: items.map((i) => ({
          tenant: 5,
          id: i.post,
          title: i.name,
          slug: 'dog' + i.post,
          sourceUrl: 'https://youtu.be/' + i.video,
        })),
      })
    if (init?.method === 'POST') {
      draft = JSON.parse(String(init.body)).value
      return Response.json({ doc: { value: draft } })
    }
    return Response.json({
      key: url.split('/').pop(),
      value: url.includes('/portal-cut-') ? draft : items,
      user: { relationTo: 'users', value: 3 },
    })
  }
  render(<Shelf tenant={5} request={request} topic="Dogs" href={(p) => '/posts/' + p.slug} />)
  fireEvent.click(screen.getByText('Open collections'))
  fireEvent.click(await screen.findByText(/Edit video project/))
  fireEvent.click((await screen.findAllByText('Move up'))[1])
  fireEvent.click(screen.getByText('Save draft'))
  await screen.findByLabelText('Post text')
  expect(draft.shots[0].post).toBe(2)
  fireEvent.click(screen.getByText('Finish quest'))
  await screen.findByText(/^Finished /)
  expect(parseProject(draft)?.finished).toBeTruthy()
  expect(() => parseProject({ ...draft, shots: draft.shots.slice(1) })).toThrow()
})

import { privateGallerySources, allowedPortalTool } from '@/services/leoBoundary'
it('restricts private galleries to owned local images on an existing post', async () => {
  const find = vi
    .fn()
    .mockResolvedValue({ docs: [{ id: 10, tenant: 5, createdBy: 3, mimeType: 'image/jpeg' }] })
  const payload = { find } as unknown as Payload
  const input = { collection: 'posts', docId: 2329, imageIds: [10] }
  expect(allowedPortalTool('add_gallery_to_page', 'tenant_admin')).toBe(true)
  expect(allowedPortalTool('add_gallery_to_page', 'tenant_member')).toBe(false)
  expect(await privateGallerySources(payload, 5, 3, input)).toBe(true)
  expect(await privateGallerySources(payload, 4, 3, input)).toBe(false)
  expect(await privateGallerySources(payload, 5, 8, input)).toBe(false)
  for (const bad of [
    { docId: null },
    { imageIds: [10, 11] },
    { imageUrls: ['https://example.org'] },
    { mode: 'remove_ids' },
    { collection: 'pages' },
  ])
    expect(await privateGallerySources(payload, 5, 3, { ...input, ...bad })).toBe(false)
})
