import React from 'react'
import { requirePortalManager } from '@/utilities/requirePortalManager'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { ChronicleStudioClient } from './ChronicleStudioClient'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Chronicle Studio',
  description: 'Turn YouTube transcripts into Enhanced Post Reports, a Time+Geo Timeline Ledger, and exportable books.',
}

export default async function ChronicleStudioPage() {
  await requirePortalManager()
  const { tenant, tenantId } = await resolveTenantFromHeaders()
  return (
    <ChronicleStudioClient
      tenantRef={tenant?.slug || (tenantId ? String(tenantId) : '1')}
    />
  )
}
