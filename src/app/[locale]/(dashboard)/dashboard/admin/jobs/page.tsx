import { setRequestLocale } from 'next-intl/server'
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { checkRole, ADMIN_ROLES } from '@/access/utilities'
import { getSettings } from '@/services/SettingService'
import { mergeJobStates } from '@/utilities/scheduledJobs'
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

  if (!user || !checkRole(ADMIN_ROLES, user)) {
    redirect(locale === 'en' ? '/dashboard' : `/${locale}/dashboard`)
  }

  const saved = await getSettings(
    payload,
    { entityName: 'ScheduledJobs', entityId: 'global' },
    { includePrivate: true },
  )
  const initialJobs = mergeJobStates(saved)

  // Surface live native Payload Jobs Queue telemetry (failed/queued rows in `payload-jobs`)
  let failedQueueCount = 0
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

  const { tenantId } = await resolveTenantFromHeaders().catch(() => ({ tenantId: 1 }))
  const youtubeStatus = await getYouTubeConnectionStatus(payload, tenantId || 1).catch(() => ({
    connected: false,
  }))

  return (
    <JobsConsoleClient
      initialJobs={initialJobs}
      failedQueueCount={failedQueueCount}
      autoRunEnabled={process.env.JOBS_AUTORUN === 'true'}
      youtubeStatus={youtubeStatus}
      tenantId={tenantId || 1}
    />
  )
}
