import { requirePortalManager } from '@/utilities/requirePortalManager'
import { SequencesConsoleClient } from './SequencesConsoleClient'

export const dynamic = 'force-dynamic'

export default async function SequencesAdminPage() {
  await requirePortalManager()
  return <SequencesConsoleClient />
}
