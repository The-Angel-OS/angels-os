import { describe, expect, it } from 'vitest'
import { rehearsal } from '../../src/services/commerceRehearsal'
describe('Offline commerce rehearsal', () => {
  it('isolates each paid, shipped and refunded fixture', () => {
    const checks = rehearsal()
    expect(checks).toHaveLength(11)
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

import { sandboxCycle } from '../../src/services/sandboxCycle'
it('fails closed without sandbox credentials and validates a simulated sandbox payment and refund', async () => {
  const original = globalThis.fetch
  const urls: string[] = []
  const money = { amount: 2500, currency: 'USD' }
  try {
    globalThis.fetch = async (url, init) => {
      urls.push(String(url))
      const body = JSON.parse(String(init?.body || '{}'))
      if (String(url).includes('/locations/'))
        return Response.json({
          location: { id: 'demo', status: 'ACTIVE', capabilities: ['CREDIT_CARD_PROCESSING'] },
        })
      if (String(url).endsWith('/payments/pay'))
        return Response.json({
          payment: {
            id: 'pay',
            location_id: 'demo',
            reference_id: 'guardian-34',
            status: 'COMPLETED',
            amount_money: money,
            refunded_money: money,
            refund_ids: ['ref'],
          },
        })
      if (String(url).endsWith('/payments')) {
        expect(body.source_id).toBe('cnon:card-nonce-ok')
        return Response.json({ payment: { ...body, id: 'pay', status: 'COMPLETED' } })
      }
      return Response.json({
        refund: { id: 'ref', payment_id: 'pay', amount_money: money, status: 'COMPLETED' },
      })
    }
    const env = { SQUARE_SANDBOX_ACCESS_TOKEN: 'test', SQUARE_SANDBOX_LOCATION_ID: 'demo' }
    expect((await sandboxCycle('guardian-34', {})).providerVerified).toBe(false)
    expect(
      (await sandboxCycle('guardian-34', { ...env, SQUARE_ACCESS_TOKEN: 'test' })).providerVerified,
    ).toBe(false)
    expect(urls).toHaveLength(0)
    expect((await sandboxCycle('guardian-34', env)).providerVerified).toBe(true)
    expect(urls).toHaveLength(5)
    expect(urls.every((url) => new URL(url).hostname === 'connect.squareupsandbox.com')).toBe(true)
  } finally {
    globalThis.fetch = original
  }
})
