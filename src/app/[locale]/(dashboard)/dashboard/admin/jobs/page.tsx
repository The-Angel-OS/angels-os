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
  const builtInJobs = isPlatformAdmin
    ? allJobs
    : allJobs.filter((j) => getJobScope(j) !== 'platform')
  const dynamicJobs =
    tenantId != null
      ? (await loadDynamicJobInstances(payload, tenantId)).map(buildDynamicJobView)
      : []
  const initialJobs = [...dynamicJobs, ...builtInJobs]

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
