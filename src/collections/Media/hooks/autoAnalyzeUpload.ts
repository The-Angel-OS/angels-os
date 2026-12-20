import type { Payload } from 'payload'
import type { Media } from '@/payload-types'

export async function autoAnalyzeUpload(doc: Media, payload: Payload) {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.GOOGLE_AI_API_KEY) return
  const tenant = typeof doc.tenant === 'object' ? doc.tenant?.id : doc.tenant
  const { buildMediaMeta } = await import('@/utilities/mediaAnalysis')
  const result = await buildMediaMeta(payload, {
    mediaDoc: { ...doc },
    tenantId: tenant ?? undefined,
  })
  if (!result.success) throw new Error(result.error || 'Analysis failed')
}
