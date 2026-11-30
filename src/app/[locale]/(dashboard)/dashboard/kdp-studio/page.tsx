import React from 'react'
import { requirePortalManager } from '@/utilities/requirePortalManager'
import { KdpStudioClient } from './KdpStudioClient'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'KDP & Coloring Book Studio',
  description: 'Architect, illustrate, and export Amazon KDP print-ready coloring books with LEO AI.',
}

export default async function KdpStudioPage() {
  await requirePortalManager()
  return <KdpStudioClient />
}
