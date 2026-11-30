import { describe, it, expect } from 'vitest'
import { formatMediaBytes, matchesMediaFilter } from '@/components/MediaBrowser/MediaGridViewer'

describe('Shared MediaBrowser control library', () => {
  it('formats byte sizes cleanly', () => {
    expect(formatMediaBytes(0)).toBe('')
    expect(formatMediaBytes(512)).toBe('512 B')
    expect(formatMediaBytes(3600000)).toBe('3.4 MB')
  })

  it('filters by type (image/video/document) and free-text query across filename, caption, author', () => {
    const img = {
      filename: '20260811_152549.jpg',
      caption: 'Deer by the road',
      authorName: 'Tyler Suzanne',
      mimeType: 'image/jpeg',
      isImage: true,
    }
    const vid = {
      filename: 'clip.mp4',
      authorName: 'Kenneth',
      mimeType: 'video/mp4',
      isImage: false,
      isVideo: true,
    }
    const pdf = {
      filename: 'brochure.pdf',
      authorName: 'LEO',
      mimeType: 'application/pdf',
      isImage: false,
    }

    expect(matchesMediaFilter(img, '', 'image')).toBe(true)
    expect(matchesMediaFilter(img, '', 'video')).toBe(false)
    expect(matchesMediaFilter(img, 'tyler', 'all')).toBe(true)
    expect(matchesMediaFilter(img, 'deer', 'image')).toBe(true)
    expect(matchesMediaFilter(vid, '', 'video')).toBe(true)
    expect(matchesMediaFilter(pdf, '', 'document')).toBe(true)
    expect(matchesMediaFilter(pdf, 'brochure', 'document')).toBe(true)
    expect(matchesMediaFilter(pdf, 'deer', 'document')).toBe(false)
  })
})
