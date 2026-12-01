import { describe, it, expect } from 'vitest'
import {
  buildJobView,
  defaultJobState,
  formatIntervalLabel,
  getScheduledJobDef,
  resolveIntervalMinutes,
  shouldRunJobNow,
} from '@/utilities/scheduledJobs'
import {
  buildSpacesDigestHtml,
  matchMentionedMembers,
  parseMentions,
  parseSpaceEmailPref,
  toMentionHandle,
} from '@/utilities/spacesNotifications'

describe('Editable Scheduled Jobs Engine', () => {
  it('registers spaces-digest and daily youtube-poll in registry', () => {
    const yt = getScheduledJobDef('youtube-poll')
    const digest = getScheduledJobDef('spaces-digest')
    expect(yt?.defaultIntervalMinutes).toBe(1440)
    expect(yt?.scheduleLabel).toBe('Daily')
    expect(digest?.defaultIntervalMinutes).toBe(1440)
    expect(digest?.endpointPath).toBe('/api/spaces-ops/digest-cron')
  })

  it('resolves cadence presets, aliases, reset, and custom minutes', () => {
    expect(resolveIntervalMinutes({ preset: 'daily' })).toBe(1440)
    expect(resolveIntervalMinutes({ preset: 'hourly' })).toBe(60)
    expect(resolveIntervalMinutes({ preset: 'weekly' })).toBe(10080)
    expect(resolveIntervalMinutes({ preset: '6h' })).toBe(360)
    expect(resolveIntervalMinutes({ preset: 'default' })).toBe(0)
    expect(resolveIntervalMinutes({ intervalMinutes: 90 })).toBe(90)
    expect(resolveIntervalMinutes({ intervalMinutes: 2 })).toBeNull()
    expect(resolveIntervalMinutes({ preset: 'bogus' })).toBeNull()
  })

  it('formats custom and preset intervals cleanly', () => {
    expect(formatIntervalLabel(60)).toBe('Hourly')
    expect(formatIntervalLabel(1440)).toBe('Daily')
    expect(formatIntervalLabel(180)).toBe('Every 3 hours')
    expect(formatIntervalLabel(4320)).toBe('Every 3 days')
  })

  it('gates cron execution by enabled state and elapsed interval', () => {
    const def = getScheduledJobDef('youtube-poll')!
    const now = Date.parse('2026-11-30T18:00:00Z')

    // Paused job never runs
    const paused = { ...defaultJobState(def), enabled: false }
    expect(shouldRunJobNow(paused, def, now)).toEqual({ run: false, reason: 'paused' })

    // Daily override: ran 2 hours ago -> skip
    const dailyRecent = {
      ...defaultJobState(def),
      intervalMinutes: 1440,
      lastRunAt: '2026-11-30T16:00:00Z',
    }
    const recentGate = shouldRunJobNow(dailyRecent, def, now)
    expect(recentGate.run).toBe(false)
    expect(recentGate.reason).toBe('interval_not_elapsed')
    expect(recentGate.nextDueInMin).toBeGreaterThan(1300)

    // Daily override: ran 24 hours ago -> run
    const dailyDue = {
      ...defaultJobState(def),
      intervalMinutes: 1440,
      lastRunAt: '2026-11-29T18:00:00Z',
    }
    expect(shouldRunJobNow(dailyDue, def, now)).toEqual({ run: true })
  })

  it('computes buildJobView with custom schedule flags', () => {
    const def = getScheduledJobDef('youtube-poll')!
    const view = buildJobView(def, { ...defaultJobState(def), intervalMinutes: 360 })
    expect(view.effectiveIntervalMinutes).toBe(360)
    expect(view.scheduleLabel).toBe('Every 6 hours')
    expect(view.isCustomSchedule).toBe(true)
  })
})

describe('Spaces @mentions & Email Notifications', () => {
  it('extracts @mentions while ignoring email addresses', () => {
    const text = 'Hey @kenneth and @LEO, check out info@spacesangels.com — cc @mary-jane!'
    expect(parseMentions(text)).toEqual(['kenneth', 'leo', 'mary-jane'])
  })

  it('matches members by first name, full handle, or email local part', () => {
    const members = [
      { userId: '3', name: 'Kenneth Courtney', email: 'kenneth@example.com' },
      { userId: '9', name: 'Geordi La Forge', email: 'chief@enterprise.org' },
    ]
    expect(toMentionHandle('Kenneth Courtney')).toBe('kenneth-courtney')
    const matched1 = matchMentionedMembers(['kenneth'], members)
    expect(matched1.map((m) => m.userId)).toEqual(['3'])
    const matched2 = matchMentionedMembers(['chief', 'kenneth-courtney'], members)
    expect(matched2.map((m) => m.userId)).toEqual(['3', '9'])
  })

  it('defaults Space email preference to mentions on empty or malformed JSON', () => {
    expect(parseSpaceEmailPref(undefined).mode).toBe('mentions')
    expect(parseSpaceEmailPref('not-json').mode).toBe('mentions')
    expect(parseSpaceEmailPref(JSON.stringify({ mode: 'digest' })).mode).toBe('digest')
  })

  it('renders a clean Guardian Angel digest email', () => {
    const digest = buildSpacesDigestHtml({
      userName: 'Kenneth',
      baseUrl: 'https://spacesangels.com',
      items: [
        {
          spaceId: '18',
          spaceName: 'Bridge',
          channelSlug: 'general',
          authorName: 'Spock',
          text: 'Sensors indicate all systems nominal.',
          createdAt: '2026-11-30T17:00:00Z',
        },
      ],
    })
    expect(digest.subject).toContain('1 update')
    expect(digest.html).toContain('Guardian Digest')
    expect(digest.html).toContain('https://spacesangels.com/dashboard/spaces?space=18&channel=general')
    expect(digest.text).toContain('[Bridge #general] Spock:')
  })
})
