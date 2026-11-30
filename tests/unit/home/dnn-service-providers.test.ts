import { describe, it, expect } from 'vitest'
import {
  SERVICE_PROVIDER_PARENT_SPEC,
  SERVICE_PROVIDER_CHILD_SPECS,
} from '@/utilities/platformServiceProviderPages'
import { injectPagesUnderHome } from '@/utilities/pagesNav'

describe('DNN Page-Tree Navigation — For Service Providers', () => {
  it('defines a parent page + 4 ordered child pages with zero h1 inside Content blocks', () => {
    const mockMedia = {
      showcaseVideo: 2860,
      showcaseStore: 2861,
      showcaseCommunity: 2862,
      mediaMerch: 2863,
      mediaSpaces: 2864,
    }

    const allSpecs = [SERVICE_PROVIDER_PARENT_SPEC, ...SERVICE_PROVIDER_CHILD_SPECS]
    expect(allSpecs).toHaveLength(5)

    for (const spec of allSpecs) {
      const layout = spec.buildLayout(mockMedia)
      expect(layout.length).toBeGreaterThanOrEqual(2)
      for (const block of layout) {
        if (block.blockType === 'content') {
          for (const col of block.columns || []) {
            expect(JSON.stringify(col.richText || {})).not.toContain('"tag":"h1"')
          }
        }
      }
    }
  })

  it('automatically nests all 4 child CMS pages under For Service Providers via pagesNav DNN tree', () => {
    const headerNav = [
      { id: 'home', link: { type: 'custom', label: 'Home', url: '/' } },
      { id: 'creators', link: { type: 'custom', label: 'For Creators', url: '/how-it-works' } },
      { id: 'sp', link: { type: 'custom', label: 'For Service Providers', url: '/for-service-providers' } },
      { id: 'pricing', link: { type: 'custom', label: 'Pricing', url: '/pricing' } },
    ]

    const pages = [
      { id: 500, slug: 'for-service-providers', title: 'For Service Providers', navOrder: 20, showInNav: true, parent: null },
      ...SERVICE_PROVIDER_CHILD_SPECS.map((c, idx) => ({
        id: 501 + idx,
        slug: c.slug,
        title: c.title,
        navLabel: c.navLabel,
        navOrder: c.navOrder,
        showInNav: true,
        parent: 500,
      })),
    ]

    const result = injectPagesUnderHome(headerNav, pages, { excludeTopLevel: true })
    const spItem = result.find((i) => i.link.url === '/for-service-providers')
    expect(spItem?.children?.map((c: any) => c.link.url)).toEqual([
      '/local-service-businesses',
      '/coaches-and-educators',
      '/ministries-and-nonprofits',
      '/agencies-and-studios',
    ])
  })
})
