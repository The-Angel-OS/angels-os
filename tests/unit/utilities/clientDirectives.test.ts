import { describe, expect, it } from 'vitest'
import {
  encodeClientDirectiveMarker,
  extractClientDirectives,
  stripClientDirectives,
} from '@/utilities/clientDirectives'

describe('Pattern 1 Client Directives Protocol (clientDirectives.ts)', () => {
  it('encodes, extracts, and cleanly strips multiple client directives from LEO replies', () => {
    const m1 = encodeClientDirectiveMarker({
      type: 'switch_portal',
      slug: 'uap',
    })
    const m2 = encodeClientDirectiveMarker({
      type: 'switchboard_upsert',
      itemText: '★ #UAP-WIRE',
      route: '/chat?channel=uap-wire',
      pane: 'home',
      span: 'half',
    })
    const reply = `Switched you to UAP and pinned #uap-wire to your Home Switchboard.\n\n${m1}\n${m2}`

    const extracted = extractClientDirectives(reply)
    expect(extracted).toHaveLength(2)
    expect(extracted[0]).toEqual({ type: 'switch_portal', slug: 'uap' })
    expect(extracted[1]).toMatchObject({
      type: 'switchboard_upsert',
      itemText: '★ #UAP-WIRE',
      span: 'half',
    })

    const clean = stripClientDirectives(reply)
    expect(clean).toBe('Switched you to UAP and pinned #uap-wire to your Home Switchboard.')
    expect(clean).not.toContain('CLIENT_DIRECTIVE')
  })
})
