import { describe, expect, it } from 'vitest'
import sharp from 'sharp'

import {
  buildTitleBannerSvg,
  compositeDashcamThumbnail,
  extractYouTubeVideoId,
  parseDashcamDateAndTitle,
} from '@/lib/youtube/thumbnailEnhancer'

describe('YouTube Dashcam Thumbnail Enhancer', () => {
  it('transcribes YYMMDD date prefix and strips redundant 4K Dashcam tokens', () => {
    const res = parseDashcamDateAndTitle(
      '261120 4K Dashcam Drive to Work down 618 to and from Williston in the Rain',
    )
    expect(res.dateBadge).toBe('NOV 20, 2026')
    expect(res.headline).not.toContain('261120')
    expect(res.headline).not.toMatch(/DASHCAM/i)
    expect(res.headline).toContain('DRIVE TO WORK')
  })

  it('transcribes YYMMDD + military time range and gives clean default headline for generic Trip', () => {
    const res = parseDashcamDateAndTitle('260914 1835 1846 4K Dashcam Trip')
    expect(res.dateBadge).toBe('SEP 14, 2026 · 6:35 PM')
    expect(res.headline).toBe('4K DASHCAM ROAD TRIP')
  })

  it('falls back to publishedOn date when title has no leading date prefix', () => {
    const res = parseDashcamDateAndTitle(
      'From our dance party this morning in the dash cam',
      '2026-03-23T14:00:00.000Z',
    )
    expect(res.dateBadge).toBe('MAR 23, 2026')
    expect(res.headline).toContain('FROM OUR DANCE PARTY')
  })

  it('extracts YouTube video IDs from watch, youtu.be, shorts, and bare IDs', () => {
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=SjfFbPWtjLs')).toBe('SjfFbPWtjLs')
    expect(extractYouTubeVideoId('https://youtu.be/UYdUfeDEF0c?t=12')).toBe('UYdUfeDEF0c')
    expect(extractYouTubeVideoId('https://www.youtube.com/shorts/jfgYgcvSZxg')).toBe('jfgYgcvSZxg')
    expect(extractYouTubeVideoId('HARuUnxxC6c')).toBe('HARuUnxxC6c')
    expect(extractYouTubeVideoId('invalid')).toBeNull()
    expect(extractYouTubeVideoId('https://example.com/watch?v=nope')).toBeNull()
  })

  it('renders a Fontconfig-free 1280x720 title banner SVG and composites a < 2MB JPEG thumbnail', async () => {
    const svg = buildTitleBannerSvg('WILLISTON IN THE RAIN', 'NOV 20, 2026')
    const svgStr = svg.toString('utf8')
    expect(svgStr).not.toContain('<text')
    expect(svgStr).toContain('<path d=')

    const baseImage = await sharp({
      create: { width: 1280, height: 720, channels: 3, background: { r: 30, g: 80, b: 140 } },
    })
      .jpeg()
      .toBuffer()

    const overlayImage = await sharp({
      create: { width: 1280, height: 720, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer()

    const out = await compositeDashcamThumbnail({
      baseImage,
      overlayImage,
      headline: 'WILLISTON IN THE RAIN',
      dateBadge: 'NOV 20, 2026',
    })
    const meta = await sharp(out).metadata()
    expect(meta.width).toBe(1280)
    expect(meta.height).toBe(720)
    expect(meta.format).toBe('jpeg')
    expect(out.length).toBeGreaterThan(5_000)
    expect(out.length).toBeLessThan(2 * 1024 * 1024)
  })
})
