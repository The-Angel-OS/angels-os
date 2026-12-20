import { it, expect } from 'vitest'
import { watchVideo, sitemapVideo } from '@/utilities/videoSeo'
const post = { title: 'A & B <Live>', _status: 'published', access: 'public', sourceType: 'youtube',
  sourceUrl: 'https://youtu.be/abcdefghijk', publishedOn: '2026-01-01', meta: {description: 'One & two'} }
it('describes the player and escapes the XML once', () => {
  expect(watchVideo(post)?.name).toBe(post.title)
  const entry = sitemapVideo(post).videos?.[0]
  expect(entry?.player_loc).toBe('https://www.youtube.com/embed/abcdefghijk')
  expect(entry?.title).toBe('A &amp; B &lt;Live&gt;')
  expect(entry?.description).toBe('One &amp; two')
})
it('excludes private, draft, malformed and incomplete posts', () => {
  for (const override of [{ access: 'purchase' }, { _status: 'draft' }, { meta: null }, { publishedOn: null },
    { sourceType: 'manual' }, {sourceUrl: 'https://notyoutube.com/watch?v=abcdefghijk'}]) {
    expect(watchVideo({...post, ...override})).toBeNull()
    expect(sitemapVideo({...post, ...override})).toEqual({})
  }
})
