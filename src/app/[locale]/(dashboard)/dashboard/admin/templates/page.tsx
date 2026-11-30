import { setRequestLocale } from 'next-intl/server'
import { requirePortalManager } from '@/utilities/requirePortalManager'
import { SiteTemplatesClient } from './SiteTemplatesClient'

export const dynamic = 'force-dynamic'

export default async function SiteTemplatesPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  await requirePortalManager()

  return <SiteTemplatesClient />
}
