import { setRequestLocale } from 'next-intl/server'
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { checkRole, ADMIN_ROLES } from '@/access/utilities'
import { canManagePortal } from '@/utilities/canManagePortal'
import { getSettings } from '@/services/SettingService'
import { buildDynamicJobView, getJobScope, mergeJobStates } from '@/utilities/scheduledJobs'
import { loadDynamicJobInstances } from '@/endpoints/jobs-ops'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { getYouTubeConnectionStatus } from '@/lib/youtube/youtubeOAuth'
import { JobsConsoleClient } from './JobsConsoleClient'

export const dynamic = 'force-dynamic'

export default async function ScheduledJobsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)

  const payload = await getPayload({ config: configPromise })
  const headersList = await headers()
  const { user } = await payload.auth({ headers: headersList })

  const { tenantId } = await resolveTenantFromHeaders().catch(() => ({ tenantId: null }))
  const isPlatformAdmin = Boolean(user && checkRole(ADMIN_ROLES, user))
  const isPortalMgr =
    isPlatformAdmin ||
    Boolean(user && tenantId != null && (await canManagePortal(payload, user, tenantId)))

  if (!user || !isPortalMgr) {
    redirect(locale === 'en' ? '/dashboard' : `/${locale}/dashboard`)
  }

  const saved = await getSettings(
    payload,
    { entityName: 'ScheduledJobs', entityId: 'global' },
    { includePrivate: true },
  )
  const allJobs = mergeJobStates(saved)
  // Strictly isolate portal/user jobs to THIS tenant (never leak another portal's runs/connectors)
  const tenantScopedSaved: Record<string, string> =
    tenantId != null
      ? await getSettings(
          payload,
          { entityName: 'ScheduledJobs', entityId: 'portal', tenantId: Number(tenantId) },
          { includePrivate: true },
        ).catch(() => ({} as Record<string, string>))
      : {}

  // Check whether THIS portal actually has an enabled youtube_channel connector
  let hasPortalYouTubeConnector = false
  if (tenantId != null) {
    const ytConn = await payload
      .count({
        collection: 'connectors' as any,
        where: {
          and: [
            { tenant: { equals: Number(tenantId) } },
            { type: { equals: 'youtube_channel' } },
            { enabled: { equals: true } },
          ],
        } as never,
        overrideAccess: true,
      })
      .catch(() => ({ totalDocs: 0 }))
    hasPortalYouTubeConnector = ytConn.totalDocs > 0
  }

  const scopedBuiltIn = allJobs
    .filter((j) => isPlatformAdmin || getJobScope(j) !== 'platform')
    .map((j) => {
      if (getJobScope(j) === 'platform') return j
      // Portal/User scoped job: overlay THIS tenant's state rather than global platform state
      const rawTenantState = tenantScopedSaved[`job:${j.id}`]
      if (rawTenantState) {
        try {
          const parsed = JSON.parse(rawTenantState) as Partial<typeof j>
          return { ...j, ...parsed }
        } catch {
          /* ignore */
        }
      }
      // If this portal has no YouTube channel connector, never show another portal's active YouTube Poller stats
      if (j.id === 'youtube-poll' && !hasPortalYouTubeConnector) {
        return {
          ...j,
          enabled: false,
          lastStatus: 'idle' as const,
          lastRunAt: null,
          lastDurationMs: null,
          lastSummary: 'No YouTube channel sync connector configured on this portal.',
          runCount: 0,
        }
      }
      return {
        ...j,
        lastRunAt: null,
        lastStatus: 'idle' as const,
        lastDurationMs: null,
        lastSummary: null,
        runCount: 0,
      }
    })

  const dynamicJobs =
    tenantId != null
      ? (await loadDynamicJobInstances(payload, tenantId)).map(buildDynamicJobView)
      : []
  const initialJobs = [...dynamicJobs, ...scopedBuiltIn]

  // Surface live native Payload Jobs Queue telemetry (failed/queued rows in `payload-jobs`)
  let failedQueueCount = 0
  if (isPlatformAdmin) {
    try {
      const failedRes = await payload.count({
        collection: 'payload-jobs',
        where: { hasError: { equals: true } },
        overrideAccess: true,
      })
      failedQueueCount = failedRes.totalDocs
    } catch {
      /* non-fatal if payload-jobs table is unavailable */
    }
  }

  // Strictly tenant-isolated YouTube status — NEVER fall back to tenant 1
  const youtubeStatus =
    tenantId != null
      ? await getYouTubeConnectionStatus(payload, tenantId).catch(() => ({
          connected: false,
        }))
      : { connected: false }

  return (
    <JobsConsoleClient
      initialJobs={initialJobs}
      failedQueueCount={failedQueueCount}
      autoRunEnabled={process.env.JOBS_AUTORUN === 'true'}
      youtubeStatus={youtubeStatus}
      tenantId={tenantId ?? undefined}
      isPlatformAdmin={isPlatformAdmin}
    />
  )
}
