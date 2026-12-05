import React from 'react'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { headers } from 'next/headers'

import { YouTubeThumbnailUpdater } from '@/components/YouTubeThumbnailUpdater'
import { canManagePortal } from '@/utilities/canManagePortal'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import {
  extractYouTubeVideoId,
  getThumbnailEnhancerLedger,
  parseDashcamDateAndTitle,
} from '@/lib/youtube/thumbnailEnhancer'
import { getYouTubeLocalizationsLedger } from '@/lib/youtube/youtubeLocalizations'

export interface YouTubeControlsBlockProps {
  videoUrl?: string | null
  defaultDigestPreset?: 'trip_memoir' | 'history_dossier' | 'creator_doc' | null
  docContext?: {
    id?: number | string
    collection?: string
    sourceUrl?: string | null
    title?: string | null
    publishedOn?: string | null
    hasTranscript?: boolean
    hasDescription?: boolean
    hasDigest?: boolean
  }
}

export const YouTubeControlsBlockComponent: React.FC<YouTubeControlsBlockProps> = async ({
  videoUrl,
  defaultDigestPreset = 'trip_memoir',
  docContext,
}) => {
  const effectiveUrl = videoUrl || docContext?.sourceUrl || ''
  const videoId = extractYouTubeVideoId(effectiveUrl)
  if (!videoId) return null

  const { tenantId } = await resolveTenantFromHeaders()
  if (!tenantId) return null

  try {
    const payload = await getPayload({ config: configPromise })
    const { user } = await payload.auth({ headers: await headers() })
    if (!user || !(await canManagePortal(payload, user, tenantId))) return null

    const parsed = parseDashcamDateAndTitle(
      String(docContext?.title || ''),
      docContext?.publishedOn,
    )
    const [ledger, locLedger] = await Promise.all([
      getThumbnailEnhancerLedger(payload, tenantId),
      getYouTubeLocalizationsLedger(payload, tenantId),
    ])

    return (
      <YouTubeThumbnailUpdater
        tenantId={Number(tenantId)}
        postId={docContext?.id || ''}
        videoId={videoId}
        initialVideoTitle={String(docContext?.title || '')}
        initialHeadline={parsed.headline}
        initialDateBadge={parsed.dateBadge}
        initialVibeTag={parsed.vibeTag}
        initiallyEnhanced={Boolean(ledger.processed?.[videoId])}
        initialHasTranscript={Boolean(docContext?.hasTranscript)}
        initialHasDescription={Boolean(docContext?.hasDescription)}
        initialHasDigest={Boolean(docContext?.hasDigest)}
        initialIsLocalized={Boolean(locLedger.localized?.[videoId])}
        defaultDigestPreset={defaultDigestPreset || 'trip_memoir'}
      />
    )
  } catch {
    return null
  }
}
