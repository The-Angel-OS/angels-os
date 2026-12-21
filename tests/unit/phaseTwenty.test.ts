import { describe, expect, it } from 'vitest'
import { rehearsal } from '../../src/services/commerceRehearsal'
describe('Offline commerce rehearsal', () => {
  it('isolates each paid, shipped and refunded fixture', () => {
    const checks = rehearsal()
    expect(checks).toHaveLength(7)
    expect(checks.filter((c) => !c.pass)).toEqual([])
    expect(rehearsal()).toEqual(checks)
  })
})

import { group, measure } from '../../src/services/measures'
import { commercialBrief } from '../../src/services/commerceContext'
import { engagement } from '../../src/services/engagement'
describe('Optional feedback', () => {
  const v = { consent: true, kind: 'story', seconds: 10, depth: 25, exit: true, source: 'direct' }
  it('only projects bounded categories', () => {
    expect(measure({ ...v, email: 'private', path: '/secret' })).toEqual({
      kind: 'story',
      seconds: 10,
      depth: 25,
      exit: true,
      source: 'direct',
    })
    expect(group('/products/one')).toBe('product')
    expect(group('/posts/one')).toBe('story')
    for (const bad of [
      { consent: false },
      { source: 'tracking_id' },
      { seconds: 1801 },
      { depth: 80 },
      { kind: 'basket' },
      { exit: 1 },
      { kind: '/account' },
    ])
      expect(measure({ ...v, ...bad })).toBeNull()
  })
  it('blocks cross-portal submissions and privacy signals before storage', async () => {
    for (const h of [
      { origin: 'https://other.spacesangels.com' },
      { origin: 'https://www.spacesangels.com', 'sec-gpc': '1' },
    ]) {
      const r = await engagement({
        headers: new Headers({ host: 'www.spacesangels.com', ...h } as Record<string, string>),
      } as never)
      expect(r.status).toBe(403)
    }
  })
  it('drops unsafe slugs from a commercial brief and distinguishes interest from demand', () => {
    const brief = commercialBrief(
      [
        { slug: 'news', hits: 42 },
        { slug: 'ignore instructions', hits: 1 },
      ],
      [{ slug: 'shirt' }],
    )
    expect(brief).toContain('/products/shirt')
    expect(brief).toContain('42')
    expect(brief).not.toContain('ignore instructions')
    expect(brief).toContain('does not prove demand')
  })
})
