import { setRequestLocale } from 'next-intl/server'
import { requirePortalManager } from '@/utilities/requirePortalManager'
import { RedirectsManagerClient } from './RedirectsManagerClient'

export const dynamic = 'force-dynamic'

export default async function RedirectsManagerPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  await requirePortalManager()

  return <RedirectsManagerClient />
}
