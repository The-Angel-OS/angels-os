import { describe, expect, it } from 'vitest'

import {
  classifyVideoLength,
  formatDurationLabel,
  getLengthBucketRange,
  normalizePostVideoMeta,
  parseIsoDurationToSeconds,
} from '@/utilities/videoMeta'
import {
  buildAiHarvesterFilter,
  interleaveCandidatesRoundRobin,
  normalizeHarvesterConfig,
  parseDescriptionClips,
} from '@/lib/youtube/videoHarvester'
import { SCHEDULED_JOBS_REGISTRY } from '@/utilities/scheduledJobs'

describe('Track 1 — Video Duration, Clip Pointers & Harvester', () => {
  it('parses ISO 8601 YouTube durations into seconds', () => {
    expect(parseIsoDurationToSeconds('PT58S')).toBe(58)
    expect(parseIsoDurationToSeconds('PT4M12S')).toBe(252)
    expect(parseIsoDurationToSeconds('PT3H14M22S')).toBe(11662)
    expect(parseIsoDurationToSeconds('P0D')).toBeNull()
    expect(parseIsoDurationToSeconds('')).toBeNull()
  })

  it('formats duration labels cleanly for PostCard pills', () => {
    expect(formatDurationLabel(58)).toBe('00:58')
    expect(formatDurationLabel(252)).toBe('04:12')
    expect(formatDurationLabel(11662)).toBe('3:14:22')
    expect(formatDurationLabel(0)).toBeNull()
  })

  it('classifies 3h+ videos as road-trip and shorter tiers accurately', () => {
    expect(classifyVideoLength(180)).toBe('clip')
    expect(classifyVideoLength(900)).toBe('segment')
    expect(classifyVideoLength(5400)).toBe('show')
    expect(classifyVideoLength(10800)).toBe('road-trip')
    expect(classifyVideoLength(14400)).toBe('road-trip')
    expect(getLengthBucketRange('road-trip')).toEqual({ minSec: 10800 })
    expect(getLengthBucketRange('clip')).toEqual({ minSec: 0, maxSec: 599 })
  })

  it('ignores scalar CMS metadata and preserves a valid fallback duration', () => {
    expect(normalizePostVideoMeta('unexpected')).toBeNull()
    expect(normalizePostVideoMeta(false, 75)).toBeTruthy()
  })

  it('normalizes PostVideoMeta and sorts clip pointers chronologically', () => {
    const meta = normalizePostVideoMeta(
      {
        videoId: 'abc123XYZ',
        featuredStartSec: 120,
        playlistId: 'PL_UNLISTED_1',
        clips: [
          { title: 'Second sighting', startSec: 240, platform: 'tiktok', creatorHandle: '@skywatch' },
          { title: 'First sighting', startSec: 45, platform: 'youtube' },
          { title: '', startSec: 10 }, // invalid, ignored
        ],
      },
      11662,
    )
    expect(meta?.durationLabel).toBe('3:14:22')
    expect(meta?.lengthBucket).toBe('road-trip')
    expect(meta?.featuredStartSec).toBe(120)
    expect(meta?.playlistId).toBe('PL_UNLISTED_1')
    expect(meta?.clips?.map((c) => c.startSec)).toEqual([45, 240])
    expect(meta?.clips?.[1]?.creatorHandle).toBe('@skywatch')
  })

  it('parses description chapters and detects TikTok credits/URLs', () => {
    const desc = [
      '00:00 Intro',
      '01:45 Orb over Phoenix @desert_watcher https://www.tiktok.com/@desert_watcher/video/12345',
      '1:05:10 Pilot radar debrief',
    ].join('\n')

    const clips = parseDescriptionClips(desc)
    expect(clips).toHaveLength(3)
    expect(clips[1]?.startSec).toBe(105)
    expect(clips[1]?.platform).toBe('tiktok')
    expect(clips[1]?.creatorHandle).toBe('@desert_watcher')
    expect(clips[1]?.sourceUrl).toContain('tiktok.com')
    expect(clips[2]?.startSec).toBe(3910)
  })

  it('normalizes HarvesterConfig with safe bounds and playlist defaults', () => {
    const cfg = normalizeHarvesterConfig({
      enabled: true,
      maxVideosPerRun: 101,
      lookbackHours: 2,
      playlistPrivacy: 'unlisted',
      categoryPlaylists: { 'UAP Clips': 'PL12345' },
    })
    expect(cfg.enabled).toBe(true)
    expect(cfg.maxVideosPerRun).toBe(100)
    expect(cfg.lookbackHours).toBe(6)
    expect(cfg.playlistPrivacy).toBe('unlisted')
    expect(cfg.categoryPlaylists['UAP Clips']).toBe('PL12345')
  })

  it('builds deterministic AI filter suggestions when GOOGLE_AI_API_KEY is absent', async () => {
    const prev = process.env.GOOGLE_AI_API_KEY
    delete process.env.GOOGLE_AI_API_KEY
    try {
      const suggestion = await buildAiHarvesterFilter('UAP sighting clips and TikTok compilations')
      expect(suggestion.generator).toBe('deterministic')
      expect(suggestion.searchQueries.length).toBeGreaterThan(0)
      expect(suggestion.recommendedChannels.length).toBeGreaterThan(0)
      expect(suggestion.categories.length).toBeGreaterThan(0)
    } finally {
      if (prev !== undefined) process.env.GOOGLE_AI_API_KEY = prev
    }
  })

  it('registers video-harvester and hybrid configSpec metadata in SCHEDULED_JOBS_REGISTRY', () => {
    const job = SCHEDULED_JOBS_REGISTRY.find((j) => j.id === 'video-harvester')
    expect(job).toBeDefined()
    expect(job?.defaultIntervalMinutes).toBe(1440)
    expect(job?.endpointPath).toBe('/api/harvester-ops/cron')
    expect(job?.configSpec?.mode).toBe('custom')
    expect(job?.configSpec?.customPanel).toBe('video-harvester')

    const seq = SCHEDULED_JOBS_REGISTRY.find((j) => j.id === 'sequence-tick')
    expect(seq?.configSpec?.mode).toBe('fields')
    expect(seq?.configSpec?.fields?.some((f) => f.key === 'dailyWarmupCap')).toBe(true)
  })

  it('interleaves candidates round-robin with maxPerChannelPerRun fair-share cap', () => {
    const raw = [
      { id: 'ben-1', channelId: 'UC_BEN', publishedAt: '2026-12-07T10:00:00Z' },
      { id: 'ben-2', channelId: 'UC_BEN', publishedAt: '2026-12-07T15:00:00Z' },
      { id: 'ben-3', channelId: 'UC_BEN', publishedAt: '2026-12-07T12:00:00Z' },
      { id: 'barry-1', channelId: 'UC_BARRY', publishedAt: '2026-12-07T14:00:00Z' },
      { id: 'casper-1', channelId: 'UC_CASPER', publishedAt: '2026-12-07T13:00:00Z' },
    ]
    const cap1 = interleaveCandidatesRoundRobin(raw, 1)
    expect(cap1.map((c) => c.id)).toEqual(['ben-2', 'barry-1', 'casper-1'])

    const cap2 = interleaveCandidatesRoundRobin(raw, 2)
    expect(cap2.map((c) => c.id)).toEqual(['ben-2', 'barry-1', 'casper-1', 'ben-3'])
  })
})
