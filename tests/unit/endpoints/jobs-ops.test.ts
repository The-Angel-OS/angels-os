import { describe, it, expect, vi, beforeEach } from 'vitest'

import {
  formatDurationMs,
  mergeJobStates,
  SCHEDULED_JOBS_REGISTRY,
  summarizeJobResponse,
} from '@/utilities/scheduledJobs'

const mockGetSettings = vi.fn()
const mockGetSetting = vi.fn()
const mockSetSetting = vi.fn()
const mockResolveTenant = vi.fn()
const mockSequenceTick = vi.fn()

vi.mock('@/services/SettingService', () => ({
  getSettings: (...args: unknown[]) => mockGetSettings(...args),
  getSetting: (...args: unknown[]) => mockGetSetting(...args),
  setSetting: (...args: unknown[]) => mockSetSetting(...args),
}))

vi.mock('@/utilities/resolveTenantFromHeaders', () => ({
  resolveTenantFromHeaders: (...args: unknown[]) => mockResolveTenant(...args),
}))

vi.mock('@/endpoints/sequence-tick', () => ({
  sequenceTickHandler: (...args: unknown[]) => mockSequenceTick(...args),
}))
vi.mock('@/endpoints/youtube-poll', () => ({ youtubePollHandler: vi.fn() }))
vi.mock('@/endpoints/email-poll', () => ({ emailPollHandler: vi.fn() }))
vi.mock('@/endpoints/connector-health-cron', () => ({ connectorHealthCronHandler: vi.fn() }))
vi.mock('@/endpoints/events-complete-cron', () => ({ eventsCompleteCronHandler: vi.fn() }))
vi.mock('@/endpoints/heal-stalled-messages', () => ({ healStalledMessagesHandler: vi.fn() }))
vi.mock('@/endpoints/log-consolidate', () => ({ logConsolidateHandler: vi.fn() }))
vi.mock('@/endpoints/federation-heartbeat-cron', () => ({ federationHeartbeatCronHandler: vi.fn() }))
vi.mock('@/endpoints/notifications-poll', () => ({ notificationsPollHandler: vi.fn() }))
vi.mock('@/endpoints/verify-onboarding', () => ({ verifyOnboardingHandler: vi.fn() }))
vi.mock('@/endpoints/solvency-briefing', () => ({ solvencyBriefingHandler: vi.fn() }))

import { jobsStatusHandler, jobsToggleHandler, jobsRunHandler } from '@/endpoints/jobs-ops'

describe('scheduledJobs pure utilities', () => {
  it('merges saved state with defaults across all registered jobs', () => {
    const merged = mergeJobStates({
      'job:sequence-tick': JSON.stringify({
        enabled: false,
        lastRunAt: '2026-11-30T01:00:00.000Z',
        lastStatus: 'ok',
        lastDurationMs: 420,
        lastSummary: 'HTTP 200 · sent=3',
        runCount: 7,
      }),
    })
    expect(merged).toHaveLength(SCHEDULED_JOBS_REGISTRY.length)
    const seq = merged.find((j) => j.id === 'sequence-tick')!
    expect(seq.enabled).toBe(false)
    expect(seq.lastStatus).toBe('ok')
    expect(seq.runCount).toBe(7)
    const yt = merged.find((j) => j.id === 'youtube-poll')!
    expect(yt.enabled).toBe(true)
    expect(yt.lastStatus).toBe('idle')
  })

  it('formats durations and summarizes JSON responses cleanly', () => {
    expect(formatDurationMs(null)).toBe('—')
    expect(formatDurationMs(245)).toBe('245ms')
    expect(formatDurationMs(1540)).toBe('1.54s')
    expect(summarizeJobResponse(200, JSON.stringify({ processed: 4, ok: true }))).toContain('processed=4')
  })
})

describe('jobs-ops endpoints (#21.3)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockResolveTenant.mockResolvedValue({ tenantId: 1 })
    mockGetSettings.mockResolvedValue({})
    mockGetSetting.mockResolvedValue(undefined)
    mockSetSetting.mockResolvedValue(undefined)
  })

  it('enforces 401 for anonymous and 403 for non-admin users', async () => {
    const anonReq = { user: null, payload: {} }
    expect((await jobsStatusHandler(anonReq as never)).status).toBe(401)

    const memberReq = { user: { id: 5, roles: ['customer'] }, payload: {} }
    expect((await jobsStatusHandler(memberReq as never)).status).toBe(403)
  })

  it('toggles job enabled state for super_admin', async () => {
    const req = {
      user: { id: 1, roles: ['super_admin'] },
      payload: {},
      json: async () => ({ jobId: 'youtube-poll', enabled: false }),
    }
    const res = await jobsToggleHandler(req as never)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.ok).toBe(true)
    expect(json.job.enabled).toBe(false)
    expect(mockSetSetting).toHaveBeenCalledTimes(1)
  })

  it('runs a scheduled job immediately and records telemetry', async () => {
    mockSequenceTick.mockResolvedValue(Response.json({ ok: true, sent: 2 }, { status: 200 }))
    const req = {
      user: { id: 1, email: 'admin@spacesangels.com', roles: ['super_admin'] },
      url: 'https://spacesangels.com/api/jobs-ops/run',
      headers: new Headers(),
      payload: {},
      json: async () => ({ jobId: 'sequence-tick' }),
    }
    const res = await jobsRunHandler(req as never)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.ok).toBe(true)
    expect(json.job.lastStatus).toBe('ok')
    expect(json.job.runCount).toBe(1)
    expect(json.job.lastSummary).toContain('sent=2')
    expect(mockSetSetting).toHaveBeenCalledTimes(1)
  })
})
