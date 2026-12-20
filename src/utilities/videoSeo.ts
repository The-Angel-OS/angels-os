import { computeEmbedUrl } from './computeEmbedUrl'

type WatchPost = {
  _status?: string | null
  access?: string | null
  title?: string | null
  sourceType?: string | null
  sourceUrl?: string | null
  publishedOn?: string | null
  meta?: { description?: string | null } | null
}

// Keep the post and the sitemap in sync. Only the public, primary player qualifies.
export function watchVideo(post: WatchPost) {
  if (post._status !== 'published' || (post.access && post.access !== 'public') ||
      post.sourceType !== 'youtube' || !post.sourceUrl || !post.publishedOn) return null
  const date = new Date(post.publishedOn)
  if (!Number.isFinite(date.valueOf()) || date.valueOf() > Date.now()) return null
  let url: URL
  try { url = new URL(post.sourceUrl) } catch { return null }
  if (!/^https?:$/.test(url.protocol) || !/^(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be)$/.test(url.hostname)) return null
  const { provider, videoId, embedUrl } = computeEmbedUrl(post.sourceUrl)
  if (provider !== 'youtube' || !embedUrl || !videoId || !/^[\w-]{11}$/.test(videoId)) return null
  const name = post.title?.trim()
  const description = post.meta?.description?.trim()
  if (!name || !description) return null
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name, description,
    thumbnailUrl: 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg',
    embedUrl, uploadDate: date.toISOString(),
  }
}

// Next's video sitemap serializer interpolates these fields verbatim.
function xml(text: string, max: number) {
  return Array.from(text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ''))
    .slice(0, max).join('').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

export function sitemapVideo(post: WatchPost) {
  const v = watchVideo(post)
  return v ? { videos: [{
    title: xml(v.name, 100), description: xml(v.description, 2048),
    thumbnail_loc: v.thumbnailUrl, player_loc: v.embedUrl, publication_date: v.uploadDate,
  }] } : {}
}
