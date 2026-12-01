import { describe, it, expect } from 'vitest'
import {
  buildDeterministicReciprocalMeta,
  formatYouTubeDescription,
} from '@/utilities/videoReciprocalMeta'
import { hasExistingYouTubeChapters } from '@/lib/youtube/youtubeOAuth'

describe('Reciprocal YouTube Transcript -> Description & Chapters', () => {
  it('derives timestamped chapters, keywords, and YouTube-ready description deterministically', () => {
    const segments = [
      { startSec: 0, text: 'Welcome back to Clearwater Cruisin on a sunny morning.' },
      { startSec: 95, text: 'We are heading down US 19 past the old bay bridge.' },
      { startSec: 210, text: 'Talking today about community resilience and keeping faith.' },
      { startSec: 340, text: 'Stopped by the marina where the boats were heading out.' },
      { startSec: 480, text: 'Final thoughts and blessings for the week ahead.' },
    ]
    const meta = buildDeterministicReciprocalMeta({
      title: 'Clearwater Morning Drive & Marina Reflections',
      segments,
    })
    expect(meta.generator).toBe('deterministic')
    expect(meta.chapters.length).toBeGreaterThanOrEqual(3)
    expect(meta.chapters[0]?.timestamp).toBe('00:00')
    expect(meta.keywords).toContain('clearwater')
    expect(meta.youtubeDescription).toContain('Chapters:')
    expect(meta.youtubeDescription).toContain('00:00')
  })

  it('formats YouTube Studio description cleanly', () => {
    const desc = formatYouTubeDescription({
      summary: 'A scenic drive through Clearwater.',
      chapters: [
        { timestamp: '00:00', startSec: 0, label: 'Intro' },
        { timestamp: '03:20', startSec: 200, label: 'Bay Bridge' },
      ],
      keywords: ['clearwater', 'drive'],
    })
    expect(desc).toContain('00:00 Intro')
    expect(desc).toContain('03:20 Bay Bridge')
    expect(desc).toContain('Topics: clearwater · drive')
  })

  it('detects existing YouTube 00:00 chapters so writeback never clobbers manual chapters', () => {
    expect(hasExistingYouTubeChapters('Chapters:\n00:00 Intro\n02:15 Marina')).toBe(true)
    expect(hasExistingYouTubeChapters('0:00 Start\n1:30 Bridge')).toBe(true)
    expect(hasExistingYouTubeChapters('Just a plain description with no timestamps.')).toBe(false)
    expect(hasExistingYouTubeChapters(null)).toBe(false)
  })
})
