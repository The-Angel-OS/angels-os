import { describe, it, expect } from 'vitest'
import { UNIVERSE_ARCHETYPES } from '@/components/home/UniversalArchetypesSection'
import { WHY_SPACES_COMPARISON_ROWS } from '@/components/home/WhySpacesComparison'

describe('Sprint H — Universal Positioning & Why Spaces Comparison', () => {
  it('defines all 5 mission archetypes with valid /start deep links', () => {
    const ids = UNIVERSE_ARCHETYPES.map((a) => a.id)
    expect(ids).toEqual(['creator', 'coach', 'business', 'ministry', 'agency'])

    for (const arch of UNIVERSE_ARCHETYPES) {
      expect(arch.headline.length).toBeGreaterThan(10)
      expect(arch.capabilities.length).toBeGreaterThanOrEqual(4)
      expect(arch.leoSuperpower.toLowerCase()).toContain('leo')
      expect(arch.ctaHref).toMatch(/^\/start\?archetype=/)
      expect(arch.ctaHref).toContain(`archetype=${arch.id}`)
    }
  })

  it('compares Angel OS against AI site builders and fragmented SaaS across core moat rows', () => {
    expect(WHY_SPACES_COMPARISON_ROWS.length).toBeGreaterThanOrEqual(6)

    const spacesRow = WHY_SPACES_COMPARISON_ROWS.find((r) =>
      r.feature.toLowerCase().includes('community spaces'),
    )
    expect(spacesRow).toBeDefined()
    expect(spacesRow?.aiBuilders.status).toBe('no')
    expect(spacesRow?.angelOs.status).toBe('yes')

    for (const row of WHY_SPACES_COMPARISON_ROWS) {
      expect(row.angelOs.status).toBe('yes')
      expect(row.angelOs.note.length).toBeGreaterThan(5)
    }
  })
})
