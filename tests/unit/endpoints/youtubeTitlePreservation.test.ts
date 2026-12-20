import { describe, expect, it, vi, afterEach } from 'vitest'
import { youtubePollHandler } from '@/endpoints/youtube-poll'

vi.mock('@/utilities/resolveConnector', () => ({ findAllConnectors: async () => [
  { id: 'test', tenantId: '5', config: { channelId: 'test', autoGenerateTitle: true } },
] }))
vi.mock('@/utilities/youtubeMetadata', () => ({ fetchYouTubeChannelFeed: async () => [
  { title: '261218 1918 8K Dog Walk', videoId: 'example', sourceUrl: 'https://example.org/film' },
] }))
vi.mock('@/utilities/bridgeHelpers', () => ({ markConnectorActive: vi.fn(), markConnectorError: vi.fn() }))
vi.mock('@/utilities/youtubeTranscripts', () => ({ fetchYouTubeTranscript: async () => null }))
vi.mock('@/utilities/videoReciprocalMeta', () => ({ generateReciprocalVideoMeta: vi.fn() }))
vi.mock('@/lib/youtube/youtubeOAuth', () => ({ pushYouTubeVideoDescription: vi.fn() }))
vi.mock('@/lib/youtube/thumbnailEnhancer', () => ({ enhanceSingleVideoThumbnail: async () => ({ ok: true }) }))
vi.mock('@/services/SettingService', () => ({ getJsonSetting: async () => null }))
vi.mock('@/utilities/logError', () => ({ logCaughtError: vi.fn() }))
vi.mock('@/utilities/youtubeDescriptionFormatter', () => ({
  hasLegacyUnformattedDescription: () => false, buildYouTubePostContentBlocks: () => [],
}))

afterEach(() => vi.unstubAllEnvs())
describe('YouTube source titles', () => {
  it('previews without writes, imports intact, then preserves an edited post', async () => {
    vi.stubEnv('CRON_SECRET', 'test-only')
    const title = '261218 1918 8K Dog Walk'
    const records: unknown[] = []
    const payload = {
      find: async ({ collection }: { collection: string }) => ({
        docs: collection === 'posts' ? records : [{ id: 1 }],
      }),
      create: vi.fn(async ({ data }) => ({ id: 9, ...data })),
      update: vi.fn(async ({ data }) => data),
    }
    const poll = (extra = '') => youtubePollHandler({
      payload, headers: new Headers({ authorization: 'Bearer test-only' }),
      url: 'https://example.org/api/youtube/poll?tenantId=5' + extra,
    } as unknown as Parameters<typeof youtubePollHandler>[0])
    const preview = await poll('&previewTitles=1')
    expect((await preview.json()).entries[0].importTitle).toBe(title)
    expect(payload.create).not.toHaveBeenCalled()
    expect(payload.update).not.toHaveBeenCalled()
    const first = await poll()
    expect((await first.json()).totalCreated).toBe(1)
    expect(payload.create.mock.calls[0][0].data.title).toBe(title)
    expect(payload.update).not.toHaveBeenCalled()
    records.push({ id: 9, title: 'Editorial', meta: { title: 'SEO' }, categories: [], layout: [] })
    await poll()
    expect(payload.update).toHaveBeenCalledTimes(1)
    expect(payload.update.mock.calls[0][0].data).toEqual({ categories: [1] })
  })
})
