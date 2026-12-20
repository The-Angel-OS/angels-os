import { it, expect, vi } from 'vitest'
import { chatSendHandler } from '../../src/endpoints/chat-send'
import { operate } from '../../src/services/guardianWatch'
vi.mock('@/services/guardianWatch', () => ({ authorized: async (_db: unknown, _desk: unknown, id: number) => id === 12, operate: vi.fn() }))
vi.mock('@/utilities/apiRateLimiter', () => ({ applyRateLimit: () => null }))
vi.mock('@/access/utilities', () => ({ checkRole: () => false, ADMIN_ROLES: [] }))
vi.mock('@/utilities/logError', () => ({ logError: vi.fn() }))
vi.mock('@/utilities/ensurePageChannel', () => ({}))
vi.mock('@/utilities/spacesNotifications', () => ({}))
function send(id: number, text: string) {
  return chatSendHandler({
    user: { id }, json: async () => ({ space: 129, channel: 'hm-guardian', content: { type: 'text', text } }),
    payload: {
      findByID: async () => ({ id: 129, visibility: 'private', tenant: 50 }),
      find: async () => ({ docs: [{ role: id === 12 ? 'space_admin' : 'member' }] }),
      create: async () => ({ id: 123 }),
    },
  } as never)
}
for (const action of ['run','pause','resume','status','stop']) {
  it('passes ' + action + ' from chat and suppresses a second Leo reply', async () => {
    const result = await send(12, 'guardian ' + action)
    expect(result.status).toBe(201)
    expect((await result.json()).guardian).toBe(true)
    expect(operate).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ space: 129 }), 12, 'guardian ' + action)
  })
}
it('rejects an ordinary member', async () => {
  vi.mocked(operate).mockClear()
  expect((await send(14, 'guardian run')).status).toBe(403)
  expect(operate).not.toHaveBeenCalled()
})
