import { setRequestLocale } from 'next-intl/server'
import { requirePortalManager } from '@/utilities/requirePortalManager'
import { PermissionsMatrixClient } from './PermissionsMatrixClient'

export const dynamic = 'force-dynamic'

export default async function PermissionsMatrixPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  await requirePortalManager()

  return <PermissionsMatrixClient />
}
