import type { Payload } from 'payload'
import { fetchYouTubeChannelFeed, type YouTubeChannelFeedEntry } from '@/utilities/youtubeMetadata'
import { getValidYouTubeAccessToken } from './youtubeOAuth'

type Item = {
  id?: string
  snippet?: { title?: string; description?: string; channelTitle?: string; channelId?: string; publishedAt?: string }
  contentDetails?: { relatedPlaylists?: { uploads?: string }; videoId?: string }
  status?: { privacyStatus?: string; uploadStatus?: string }
}

export async function publicUploads(payload: Payload, tenantId: string | number, channelId: string, limit: number) {
  const rss = await fetchYouTubeChannelFeed(channelId, limit).catch(() => [])
  if (rss.length) return { source: 'rss', entries: rss }
  const empty = (reason: string) => ({ source: 'unavailable', reason, entries: [] as YouTubeChannelFeedEntry[] })
  if (!/^UC[\w-]{22}$/.test(channelId)) return empty('Invalid channel ID')
  try {
    const key = process.env.YOUTUBE_API_KEY
    const token = key ? null : await getValidYouTubeAccessToken(payload, tenantId)
    if (!key && !token) return empty('Feed unavailable. Connect YouTube for this portal or configure YOUTUBE_API_KEY.')
    const request = async (resource: string, params: Record<string, string>): Promise<Item[]> => {
      const response = await fetch('https://www.googleapis.com/youtube/v3/' + resource + '?' + new URLSearchParams(params), {
        cache: 'no-store', signal: AbortSignal.timeout(10000),
        headers: key ? { 'X-Goog-Api-Key': key } : { Authorization: 'Bearer ' + token },
      })
      if (!response.ok) throw new Error('YouTube Data API ' + resource + ' HTTP ' + response.status)
      const body = await response.json() as { items?: Item[] }
      return body.items || []
    }
    const [channel] = await request('channels', { part: 'contentDetails', id: channelId })
    const playlistId = channel?.contentDetails?.relatedPlaylists?.uploads
    if (!playlistId) return empty('Channel has no uploads playlist')
    const list = await request('playlistItems', { part: 'contentDetails', playlistId, maxResults: '50' })
    const ids = list.map(i => i.contentDetails?.videoId).filter((v): v is string => !!v && /^[\w-]{11}$/.test(v))
    if (!ids.length) return empty('Uploads playlist is empty')
    // OAuth can see private uploads. Only return public, processed videos from this exact channel.
    const videos = await request('videos', { part: 'snippet,status', id: ids.join(',') })
    const entries: YouTubeChannelFeedEntry[] = []
    for (const { id, snippet: s, status } of videos) {
      if (!id || !ids.includes(id) || s?.channelId !== channelId || !s.title || !s.publishedAt ||
          status?.privacyStatus !== 'public' || status.uploadStatus !== 'processed') continue
      entries.push({ videoId: id, channelId, title: s.title, publishedAt: s.publishedAt,
        sourceUrl: 'https://www.youtube.com/watch?v=' + id, channelName: s.channelTitle || '',
        description: s.description || '', thumbnailUrl: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg' })
    }
    return { source: 'youtube-data-api', entries: entries.slice(0, limit) }
  } catch (err) {
    return empty(err instanceof Error && /^YouTube Data API \w+ HTTP \d+$/.test(err.message) ? err.message : 'YouTube fallback failed')
  }
}
