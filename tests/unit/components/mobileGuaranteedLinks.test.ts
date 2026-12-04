/**
 * The mobile sheet previously force-appended /learn and /works onto every portal.
 * New creator portals omit both from the brochure nav (/learn lives in the
 * dashboard; /works is opt-in via tenant.features.works upstream).
 *
 * @see src/components/Header/MobileMenu.tsx
 */
import { describe, it, expect } from 'vitest'
import { withGuaranteedLinks, orderMobileMenuItems } from '@/components/Header/MobileMenu'

const item = (url: string) => ({ id: url, link: { type: 'custom', label: url, url } })
const urls = (out: Array<{ link: { url: string } }>) => out.map((i) => i.link.url)

describe('MobileMenu.withGuaranteedLinks', () => {
  it('does not inject /learn or /works onto portals without them', () => {
    expect(urls(withGuaranteedLinks([item('/')]))).toEqual(['/'])
  })

  it('preserves opt-in /works when provided upstream', () => {
    expect(urls(withGuaranteedLinks([item('/'), item('/works')]))).toEqual(['/', '/works'])
  })

  it('still respects the owner hiddenUrls filter', () => {
    expect(urls(withGuaranteedLinks([item('/'), item('/works')], ['/works']))).toEqual(['/'])
  })

  it('survives a missing menu', () => {
    expect(urls(withGuaranteedLinks(undefined as never))).toEqual([])
  })
})

describe('MobileMenu.orderMobileMenuItems', () => {
  it('always places Home (/) at the very top even when other items are pinned', () => {
    const menu = [item('/posts'), item('/shop'), item('/'), item('/events'), item('/contact')]
    const { primary, overflow } = orderMobileMenuItems(
      menu,
      ['/shop', '/events'],
      [],
      ['/contact'],
    )
    expect(urls(primary)).toEqual(['/', '/shop', '/events', '/posts'])
    expect(urls(overflow)).toEqual(['/contact'])
  })

  it('excludes hidden URLs from both primary and overflow groups', () => {
    const menu = [item('/'), item('/posts'), item('/federation/discover'), item('/contact')]
    const { primary, overflow } = orderMobileMenuItems(
      menu,
      [],
      ['/contact'],
      ['/federation/discover', '/contact'],
    )
    expect(urls(primary)).toEqual(['/', '/posts'])
    expect(urls(overflow)).toEqual(['/federation/discover'])
  })
})
