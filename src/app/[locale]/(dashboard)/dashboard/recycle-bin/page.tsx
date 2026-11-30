import { setRequestLocale } from 'next-intl/server'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { requirePortalManager } from '@/utilities/requirePortalManager'
import { listRecycleBinEntries } from '@/utilities/recycleBin'
import { RecycleBinClient } from './RecycleBinClient'

export const dynamic = 'force-dynamic'

export default async function RecycleBinPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  await requirePortalManager()

  const payload = await getPayload({ config: configPromise })
  const { tenantId } = await resolveTenantFromHeaders()
  const initialItems = tenantId ? await listRecycleBinEntries(payload, tenantId, 'all') : []

  return <RecycleBinClient initialItems={initialItems} />
}
