import { describe, expect, it } from 'vitest'
import sharp from 'sharp'

import {
  buildTitleBannerSvg,
  compositeDashcamThumbnail,
  extractYouTubeVideoId,
  parseDashcamDateAndTitle,
} from '@/lib/youtube/thumbnailEnhancer'
import {
  DEFAULT_AUTODUB_LANGUAGES,
  normalizeYouTubeLocaleCode,
} from '@/lib/youtube/youtubeLocalizations'
import { parseSrtToTranscriptSegments } from '@/lib/youtube/youtubeOAuth'
import { extractPlainTextFromLexical } from '@/lib/youtube/postEnhancementPipeline'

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

  it('detects SXM Chill Ch 55 and Sleep/Quiet Drive vibe tags automatically', () => {
    const chill = parseDashcamDateAndTitle('261202 4K Dashcam Quiet Drive with SXM Chill Ch 55 to Sleep To')
    expect(chill.dateBadge).toBe('DEC 2, 2026')
    expect(chill.vibeTag).toBe('SXM CHILL CH 55 · SLEEP & RELAX')

    const radioOnly = parseDashcamDateAndTitle('261201 4K Dashcam Sunset Cruise SXM Chill')
    expect(radioOnly.vibeTag).toBe('SXM CHILL CH 55')
  })

  it('renders a Fontconfig-free 1280x720 title banner SVG with title above date & vibe pills', async () => {
    const svg = buildTitleBannerSvg('WILLISTON IN THE RAIN', 'NOV 20, 2026', 'SXM CHILL CH 55')
    const svgStr = svg.toString('utf8')
    expect(svgStr).not.toContain('<text')
    expect(svgStr).toContain('<path d=')
    expect(svgStr).toContain('#F59E0B')
    expect(svgStr).toContain('#38BDF8')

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

  it('normalizes YouTube auto-dubbed audioTrack language codes for localizations API', () => {
    expect(DEFAULT_AUTODUB_LANGUAGES.length).toBe(20)
    expect(normalizeYouTubeLocaleCode('es-US')).toBe('es')
    expect(normalizeYouTubeLocaleCode('pt-BR')).toBe('pt')
    expect(normalizeYouTubeLocaleCode('de-DE')).toBe('de')
    expect(normalizeYouTubeLocaleCode('he')).toBe('iw')
    expect(normalizeYouTubeLocaleCode('en-US')).toBeNull()
  })

  it('parses YouTube OAuth SRT captions into merged timestamped TranscriptSegments', () => {
    const srt = [
      '1',
      '00:00:01,000 --> 00:00:04,500',
      'Good morning everyone, cruising out of Clearwater.',
      '',
      '2',
      '00:00:05,000 --> 00:00:09,000',
      'SXM Chill Channel 55 on the radio.',
      '',
      '3',
      '00:00:35,000 --> 00:00:40,000',
      'Heading past Safety Harbor now.',
    ].join('\n')
    const parsed = parseSrtToTranscriptSegments(srt)
    expect(parsed.segments.length).toBe(2)
    expect(parsed.segments[0].startSec).toBe(1)
    expect(parsed.segments[0].text).toContain('Clearwater')
    expect(parsed.segments[0].text).toContain('SXM Chill')
    expect(parsed.segments[1].startSec).toBe(35)
    expect(parsed.wordCount).toBeGreaterThan(15)
  })

  it('flattens Chronicle Lexical report into clean YouTube description plain text', () => {
    const lexical = {
      root: {
        children: [
          { type: 'heading', children: [{ text: 'Route & Stops' }] },
          { type: 'paragraph', children: [{ text: 'Ken and Tyler cruise north with Daisy, Mika, and Max.' }] },
          { type: 'list', children: [{ children: [{ text: 'Safety Harbor stop' }] }] },
        ],
      },
    }
    const text = extractPlainTextFromLexical(lexical)
    expect(text).toContain('— ROUTE & STOPS —')
    expect(text).toContain('Ken and Tyler')
    expect(text).toContain('• Safety Harbor stop')
  })
})
