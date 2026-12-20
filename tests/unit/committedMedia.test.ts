import { describe, it, expect, vi, afterEach } from 'vitest'
import type { PayloadRequest } from 'payload'
import type { Media } from '@/payload-types'
import {
  onMediaCreated,
  processUpload,
  drainMediaUploads,
} from '@/collections/Media/hooks/onMediaCreated'
import { buildMediaMeta } from '@/utilities/mediaAnalysis'

vi.mock('@/utilities/ensureSystemSpace', () => ({ resolveAiBusSpaceId: async () => '12' }))
vi.mock('@/utilities/messageContent', () => ({ wrapTextContent: (s: string) => s }))
vi.mock('@/utilities/mediaAnalysis', () => ({ buildMediaMeta: vi.fn() }))

const doc = { id: 42, tenant: 50, filename: 'movie.mp4' } as Media
function setup() {
  vi.stubEnv('GOOGLE_AI_API_KEY', 'unit-test')
  vi.mocked(buildMediaMeta).mockResolvedValue({ success: true, metaIds: [7] })
  const payload = {
    findByID: vi.fn().mockResolvedValue(doc),
    find: vi.fn().mockResolvedValue({ docs: [{ id: 1 }] }),
    create: vi.fn().mockResolvedValue({}),
    logger: { warn: vi.fn() },
  }
  const req = {
    payload,
    transactionID: 'old',
    headers: new Headers({ cookie: 'payload-tenant=1' }),
  } as unknown as PayloadRequest
  return { req, payload }
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.clearAllMocks()
})
describe('committed uploads', () => {
  it('waits for independent visibility once for both consumers', async () => {
    const { req, payload } = setup()
    payload.findByID.mockResolvedValueOnce(null)
    const args = { req, doc, operation: 'create' } as Parameters<typeof onMediaCreated>[0]
    expect(onMediaCreated(args)).toBe(doc)
    expect(payload.findByID).not.toHaveBeenCalled()
    await drainMediaUploads(req)
    expect(payload.findByID).toHaveBeenCalledTimes(2)
    expect(payload.findByID.mock.calls[0][0]).not.toHaveProperty('req')
    expect(buildMediaMeta).toHaveBeenCalledTimes(1)
    expect(payload.create).toHaveBeenCalledTimes(1)
    const call = payload.create.mock.calls[0][0]
    expect(call.data).toMatchObject({ tenant: 50, attachments: [{ media: 42 }] })
    expect(call.req.transactionID).toBeUndefined()
    expect(call.req.headers.has('cookie')).toBe(false)
    expect(call.depth).toBe(0)
  })
  it('does no work on update', async () => {
    const { req, payload } = setup()
    onMediaCreated({ req, doc, operation: 'update' } as Parameters<typeof onMediaCreated>[0])
    await drainMediaUploads(req)
    expect(payload.findByID).not.toHaveBeenCalled()
  })
  it('stops after rollback without linked writes', async () => {
    vi.useFakeTimers()
    const { req, payload } = setup()
    payload.findByID.mockResolvedValue(null)
    const check = expect(processUpload(doc, req)).rejects.toThrow('not visible')
    await vi.runAllTimersAsync()
    await check
    expect(payload.findByID).toHaveBeenCalledTimes(8)
    expect(payload.create).not.toHaveBeenCalled()
    expect(buildMediaMeta).not.toHaveBeenCalled()
  })
  it('rejects a changed owner', async () => {
    const { req, payload } = setup()
    payload.findByID.mockResolvedValue({ ...doc, tenant: { id: 51 } })
    await expect(processUpload(doc, req)).rejects.toThrow('tenant changed')
    expect(buildMediaMeta).not.toHaveBeenCalled()
    expect(payload.create).not.toHaveBeenCalled()
  })
  it('isolates an unavailable analyzer', async () => {
    const { req, payload } = setup()
    vi.mocked(buildMediaMeta).mockRejectedValueOnce(new Error('unavailable'))
    await processUpload(doc, req)
    expect(payload.create).toHaveBeenCalledTimes(1)
    expect(payload.logger.warn).toHaveBeenCalledTimes(1)
  })
  it('does not retry uncertain writes', async () => {
    const { req, payload } = setup()
    payload.create.mockRejectedValueOnce(new Error('lost response'))
    await processUpload(doc, req)
    expect(buildMediaMeta).toHaveBeenCalledTimes(1)
    expect(payload.create).toHaveBeenCalledTimes(1)
    expect(payload.logger.warn).toHaveBeenCalledTimes(1)
  })
})
