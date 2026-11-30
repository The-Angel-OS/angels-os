import { describe, it, expect } from 'vitest'
import { PLATFORM_FLAGSHIP_POSTS } from '@/utilities/platformFlagshipPosts'
import { injectPostsUnderNav } from '@/utilities/postsNav'

describe('Platform Flagship Feature Posts', () => {
  it('includes all 4 core founder/campaign posts plus storefront & LEO MCP spotlights', () => {
    const slugs = PLATFORM_FLAGSHIP_POSTS.map((p) => p.slug)
    expect(slugs).toContain('introducing-the-angel-os')
    expect(slugs).toContain('why-ai-website-builders-stop-halfway')
    expect(slugs).toContain('launch-your-portal-in-60-seconds')
    expect(slugs).toContain('join-the-angel-os-builders-space')
    expect(slugs).toContain('spaces-and-pluggable-channel-surfaces')
    expect(slugs).toContain('the-ai-bus-and-unified-channel-architecture')
    expect(slugs).toContain('kdp-coloring-book-studio-angel-os')
    expect(slugs.length).toBe(9)
  })

  it('never inserts h1 headings inside Content blocks (Rule C compliance)', () => {
    const mockMedia = {
      showcaseVideo: 2860,
      showcaseStore: 2861,
      showcaseCommunity: 2862,
      mediaMerch: 2863,
      mediaSpaces: 2864,
    }

    for (const spec of PLATFORM_FLAGSHIP_POSTS) {
      const layout = spec.buildLayout(mockMedia)
      expect(layout.length).toBeGreaterThanOrEqual(3)

      for (const block of layout) {
        if (block.blockType === 'content') {
          for (const col of block.columns || []) {
            const json = JSON.stringify(col.richText || {})
            expect(json).not.toContain('"tag":"h1"')
          }
        }
      }
    }
  })

  it('injectPostsUnderNav preserves thumbnails and marks non-public posts as membersOnly', () => {
    const nav = [{ id: 'posts', link: { type: 'custom', label: 'Posts', url: '/posts' } }]
    const out = injectPostsUnderNav(
      nav,
      [
        { slug: 'introducing-the-angel-os', title: 'Introducing The Angel OS', image: '/a.jpg', access: 'public' },
        { slug: 'vip-notes', title: 'VIP Notes', image: '/b.jpg', access: 'members' },
      ],
      { max: 30 },
    )

    const children = out[0].children
    expect(children).toHaveLength(2)
    expect(children[0].image).toBe('/a.jpg')
    expect(children[0].membersOnly).toBeUndefined()
    expect(children[1].image).toBe('/b.jpg')
    expect(children[1].membersOnly).toBe(true)
  })
})
