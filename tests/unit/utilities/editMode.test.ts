import { describe, it, expect } from 'vitest'
import { buildEditModeLinks, formatBlockLabel } from '@/utilities/editMode'

describe('Oqtane #21.2 editMode utilities', () => {
  it('formats human-readable block labels with optional custom blockName', () => {
    expect(formatBlockLabel('mediaText', null)).toBe('Media + Text')
    expect(formatBlockLabel('globeAtlas', 'old-world-atlas')).toBe('3D Globe Atlas (old-world-atlas)')
    expect(formatBlockLabel('customWidget', '  hero-strip  ')).toBe('customWidget (hero-strip)')
  })

  it('builds complete page-level links with parent child-page creation', () => {
    const links = buildEditModeLinks({
      pathname: '/for-service-providers',
      collection: 'pages',
      docId: 42,
    })

    expect(links.openInAdminHref).toBe(
      '/admin/collections/pages/42?returnTo=%2Ffor-service-providers&returnLabel=Site',
    )
    expect(links.addBlockHref).toBe(
      '/admin/collections/pages/42?returnTo=%2Ffor-service-providers&returnLabel=Site#field-layout',
    )
    expect(links.newChildPageHref).toBe(
      '/admin/collections/pages/create?parent=42&returnTo=%2Ffor-service-providers&returnLabel=Site',
    )
    expect(links.askLeoHref).toContain('/dashboard/spaces?prompt=')
    expect(decodeURIComponent(links.askLeoHref)).toContain('/for-service-providers')
    expect(decodeURIComponent(links.askLeoHref)).toContain('pages #42')
  })

  it('builds block-level LEO prompts and falls back cleanly for non-page collections', () => {
    const links = buildEditModeLinks({
      pathname: '/posts/my-episode',
      collection: 'posts',
      docId: 108,
      blockIndex: 2,
      blockType: 'transcript',
      blockName: 'Episode Transcript',
    })

    expect(links.blockLabel).toBe('Transcript (Episode Transcript)')
    expect(links.newChildPageHref).toBe(
      '/admin/collections/pages/create?returnTo=%2Fposts%2Fmy-episode&returnLabel=Site',
    )
    expect(decodeURIComponent(links.askLeoHref)).toContain('block #3 (Transcript (Episode Transcript))')
    expect(decodeURIComponent(links.askLeoHref)).toContain('page ID 108')
  })

  it('sanitizes invalid pathnames to root', () => {
    const links = buildEditModeLinks({
      pathname: 'javascript:alert(1)',
      collection: 'pages',
      docId: 7,
    })
    expect(links.openInAdminHref).toContain('returnTo=%2F&')
  })
})
