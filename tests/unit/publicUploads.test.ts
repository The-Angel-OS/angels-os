import { it, expect, vi, afterEach } from 'vitest'
import { publicUploads } from '@/lib/youtube/publicUploads'
vi.mock('@/utilities/youtubeMetadata', () => ({ fetchYouTubeChannelFeed: async () => [] }))
vi.mock('@/lib/youtube/youtubeOAuth', () => ({ getValidYouTubeAccessToken: async () => 'test' }))
afterEach(() => vi.unstubAllGlobals())
it('returns only public processed videos on the requested channel and keeps the source title', async () => {
  const channelId = 'UCdOAHfkg7LcKLlzpD8Spydw'
  const videos = ['public','unlisted','private','public','public'].map((privacyStatus,i) => ({
    id: 'abcdefghij' + i, snippet: { title: '261218 1918 8K Dog Walk', publishedAt: '2026-12-18', channelId: i === 3 ? 'foreign' : channelId },
    status: { privacyStatus, uploadStatus: i === 4 ? 'failed' : 'processed' },
  }))
  const result = (items: unknown[]) => Response.json({ items })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(result([{contentDetails:{relatedPlaylists:{uploads:'list'}}}]))
    .mockResolvedValueOnce(result(videos.map(v=>({contentDetails:{videoId:v.id}}))))
    .mockResolvedValueOnce(result(videos)))
  const response = await publicUploads({} as never,5,channelId,15)
  expect(response.entries.map(v=>v.title)).toEqual(['261218 1918 8K Dog Walk'])
})
