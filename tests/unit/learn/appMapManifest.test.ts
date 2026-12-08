import { describe, expect, it } from 'vitest'
import {
  APP_MAP_ENTRIES,
  APP_MAP_SECTIONS,
  APP_MAP_VERSION,
  exportAppMapAsMarkdown,
  filterAppMapEntries,
} from '@/lib/learn/appMapManifest'

describe('Dashboard 1-to-1 Application Map Manifest (/dashboard/learn)', () => {
  it('defines unique IDs and complete anatomy metadata on every entry', () => {
    const ids = new Set<string>()
    for (const entry of APP_MAP_ENTRIES) {
      expect(ids.has(entry.id)).toBe(false)
      ids.add(entry.id)
      expect(entry.route.startsWith('/')).toBe(true)
      expect(entry.screenshotPath.startsWith('/docs/screenshots/')).toBe(true)
      expect(entry.roles.length).toBeGreaterThan(0)
      expect(entry.manages.length).toBeGreaterThan(0)
      expect(entry.events.length).toBeGreaterThan(0)
      expect(entry.logsTo.length).toBeGreaterThan(0)
      expect(entry.testSuites.length).toBeGreaterThan(0)
    }
    expect(APP_MAP_SECTIONS.length).toBeGreaterThanOrEqual(8)
  })

  it('hides super_admin Platform Ops entries unless includePlatformOps is true', () => {
    const creatorView = filterAppMapEntries({ includePlatformOps: false })
    const adminView = filterAppMapEntries({ includePlatformOps: true })
    expect(creatorView.some((e) => e.superAdminOnly)).toBe(false)
    expect(adminView.some((e) => e.superAdminOnly)).toBe(true)
    expect(adminView.length).toBeGreaterThan(creatorView.length)
  })

  it('filters across title, route, events, logs, gaps, and testSuites', () => {
    const harvesterHits = filterAppMapEntries({ query: 'harvester-log', includePlatformOps: true })
    expect(harvesterHits.some((e) => e.id === 'content-posts')).toBe(true)

    const livekitPaywall = filterAppMapEntries({ query: 'event-registrations', includePlatformOps: true })
    expect(livekitPaywall.some((e) => e.id === 'studio-livekit')).toBe(true)

    const gapEntries = filterAppMapEntries({ onlyWithGaps: true, includePlatformOps: true })
    expect(gapEntries.some((e) => e.id === 'monetize-shop-pod' && e.status === 'wired_untested')).toBe(true)
    expect(gapEntries.some((e) => e.id === 'monetize-events')).toBe(true)
    expect(gapEntries.some((e) => e.id === 'monetize-bookings')).toBe(true)
  })

  it('exports clean versioned markdown meta-layer and includes NIMUE mobile section', () => {
    expect(APP_MAP_VERSION).toMatch(/^20\d{2}\.\d{2}\.\d{2}/)
    const nimueEntries = filterAppMapEntries({ section: 'NIMUE', includePlatformOps: true })
    expect(nimueEntries.length).toBeGreaterThanOrEqual(3)

    const md = exportAppMapAsMarkdown(APP_MAP_ENTRIES.slice(0, 2))
    expect(md).toContain(`v${APP_MAP_VERSION}`)
    expect(md).toContain('**Guarded By Tests:**')
  })
})
