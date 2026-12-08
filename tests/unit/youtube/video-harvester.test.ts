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
      maxVideosPerRun: 99,
      lookbackHours: 2,
      playlistPrivacy: 'unlisted',
      categoryPlaylists: { 'UAP Clips': 'PL12345' },
    })
    expect(cfg.enabled).toBe(true)
    expect(cfg.maxVideosPerRun).toBe(15)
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

  it('registers video-harvester in SCHEDULED_JOBS_REGISTRY as a Daily job', () => {
    const job = SCHEDULED_JOBS_REGISTRY.find((j) => j.id === 'video-harvester')
    expect(job).toBeDefined()
    expect(job?.defaultIntervalMinutes).toBe(1440)
    expect(job?.endpointPath).toBe('/api/harvester-ops/cron')
  })
})
