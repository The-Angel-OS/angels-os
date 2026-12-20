import { describe, it, expect } from 'vitest'
import { address, command, inspect, review, watches, watchFor } from '../../src/services/guardianDesk'
import { receive, authorized } from '../../src/services/guardianWatch'
const [hm, cc] = watches
const job = { ticket: 'HM-1', phase: 1, event_id: 7, operator_id: 1, generation: 0, state: 'running' }
const message = { id: 7, messageType: 'ai_agent', channel: hm.channel, channelRef: hm.id, visibility: 'tenant',
  space: hm.space, tenant: hm.tenant, metadata: { guardian: { ticket: job.ticket, phase: 0, to: 'Researcher' }} }
describe('Guardian desk', () => {
  it('only handles exact commands in the pilot channel', () => {
    expect(command(' /Guardian pause ')).toBe('pause')
    expect(command('guardian run both')).toBeUndefined()
    expect(command('please guardian stop')).toBeUndefined()
    expect(watchFor(cc.space, hm.channel)).toBeUndefined()
    expect(watchFor('129', hm.channel)).toBe(hm)
  })
  it('delivers the assigned bus message', () => {
    expect(() => receive(hm, job, message as never)).not.toThrow()
  })
  for (const change of [{ tenant: 5 }, { space: 131 }, { channel: cc.channel }, { channelRef: cc.id },
    { id: 4 }, { visibility: 'network' }, { messageType: 'user' }, { metadata: {} },
    { metadata: { guardian: { ticket: 'other', phase: 0, to: 'Researcher' } } }]) {
    it('rejects a mismatched ' + Object.keys(change)[0], () => {
      expect(() => receive(hm, job, { ...message, ...change } as never)).toThrow()
    })
  }
  it('fails closed if the room becomes public', async () => {
    expect(await authorized({ findByID: async () => ({ tenant: 50, visibility: 'public' }) } as never, hm, 1)).toBe(false)
  })
  it('blocks unsafe paths', () => {
    expect(() => address(cc, '../draft')).toThrow()
    expect(() => address(hm, 'https://elsewhere')).toThrow()
  })
  it('reports actual title, canonical and robots observations', () => {
    const url = address(hm, 'one')
    const result = inspect('<script>"<h1>"</script><h1>One</h1><link href="' + url + '" rel="canonical">',200,url,'')
    expect(result).toEqual({ headings: 1, canonical: true, excluded: false, status: 200 })
    expect(inspect('<meta name="robots" content="noindex,follow">',200,url,'').excluded).toBe(true)
    expect(inspect('',200,url,'noindex').excluded).toBe(true)
    expect(review(hm, { slug: 'one', related: 0, ...result })).toContain('related')
    expect(review(cc, { slug: 'one', related: 1, ...result })).toContain('lead media')
  })
})
