import { it, expect, vi } from 'vitest'
import robots from '@/app/robots'
const site = vi.hoisted(() => ({ host: 'www.spacesangels.com', visible: true }))
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host: site.host }) }))
vi.mock('@/utilities/fetchTenantByDomain', () => ({ fetchTenantByDomain: async (domain: string) => ({domain}) }))
vi.mock('@/utilities/mayIndexPortal', () => ({ mayIndexPortal: async () => site.visible }))
it('uses the current portal sitemap for each public request', async () => {
  for (const host of ['www.spacesangels.com', 'hauntedmoon.spacesangels.com']) {
    site.host = host
    site.visible = true
    expect((await robots()).sitemap).toBe('https://' + host + '/sitemap.xml')
  }
})
it('keeps excluded portals out of search', async () => {
  site.visible = false
  expect(await robots()).toEqual({ rules: [{userAgent:'*',disallow:'/'}] })
})
