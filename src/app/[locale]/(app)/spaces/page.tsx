import React from 'react'
import type { Metadata } from 'next'
import { headers as getHeaders } from 'next/headers'
import { redirect } from 'next/navigation'
import { getLocale } from 'next-intl/server'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import {
  buildWelcomeMessageContent,
  isPublicPreviewChannel,
} from '@/utilities/spacesMoat'
import {
  PublicSpacesPreview,
  type PublicPreviewChannel,
  type PublicPreviewMessage,
} from '@/components/spaces/PublicSpacesPreview'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const { tenant } = await resolveTenantFromHeaders()
  const siteName = tenant?.branding?.siteName || tenant?.name || 'Angel OS'
  return {
    title: 'Spaces',
    description: `Preview live community channels and join ${siteName} Spaces.`,
  }
}

function extractMessageText(rawContent: unknown): string {
  if (typeof rawContent === 'string') return rawContent
  if (rawContent && typeof rawContent === 'object') {
    const obj = rawContent as Record<string, unknown>
    if (typeof obj.text === 'string') return obj.text
    if (typeof obj.body === 'string') return obj.body
  }
  return ''
}

function extractAuthorName(msg: Record<string, unknown>): { authorName: string; isLeo: boolean; isPinned: boolean } {
  const contentObj =
    msg.content && typeof msg.content === 'object' ? (msg.content as Record<string, unknown>) : null
  const meta =
    contentObj?.metadata && typeof contentObj.metadata === 'object'
      ? (contentObj.metadata as Record<string, unknown>)
      : null
  const isLeo = msg.messageType === 'ai_agent' || Boolean(meta?.isLeoGreeter)
  const isPinned = Boolean(meta?.pinned)
  if (typeof meta?.authorName === 'string' && meta.authorName.trim()) {
    return { authorName: meta.authorName.trim(), isLeo, isPinned }
  }
  if (isLeo) {
    return { authorName: 'LEO — Community Guide', isLeo: true, isPinned }
  }
  const author = msg.author as { name?: string; email?: string } | undefined
  if (author && typeof author === 'object') {
    if (author.name) return { authorName: author.name, isLeo: false, isPinned }
    if (author.email) return { authorName: author.email.split('@')[0] || 'Member', isLeo: false, isPinned }
  }
  return { authorName: 'Community Member', isLeo: false, isPinned }
}

/**
 * /spaces — Sprint I Public Community Spaces Discovery + Authenticated Redirect
 *
 * - Authenticated users redirect straight to /dashboard/spaces (full interactive workspace).
 * - Unauthenticated visitors see a Circle/Skool-style read-only preview of open
 *   channels (#welcome, #announcements, #general), inline video embeds, a live
 *   "Ask LEO" widget, and a 1-click Join gate.
 */
export default async function SpacesRoute() {
  const payload = await getPayload({ config: configPromise })
  const requestHeaders = await getHeaders()

  // Authenticated users go directly to the full interactive Spaces dashboard
  try {
    const authResult = await payload.auth({ headers: requestHeaders })
    if (authResult?.user) {
      const locale = await getLocale()
      const prefix = locale === 'en' ? '' : `/${locale}`
      redirect(`${prefix}/dashboard/spaces`)
    }
  } catch (err) {
    // Next.js redirect() throws a special NEXT_REDIRECT error — rethrow it!
    if (err && typeof err === 'object' && 'digest' in err && String((err as { digest?: string }).digest).startsWith('NEXT_REDIRECT')) {
      throw err
    }
  }

  const { tenant } = await resolveTenantFromHeaders()
  const tenantId = tenant?.id
  const portalName = tenant?.branding?.siteName || tenant?.name || 'Angel OS'

  let spaceName = 'Community Space'
  let spaceDescription =
    'Browse open channels, pinned community guides, and recent updates. Join free to participate and chat live with LEO.'
  let memberCount = 0
  let channels: PublicPreviewChannel[] = []
  const messagesByChannel: Record<string, PublicPreviewMessage[]> = {}
  let hasMemberships = false

  if (tenantId) {
    try {
      // Check if tenant has membership tiers configured
      const tiers = await payload.find({
        collection: 'membership-tiers' as any,
        where: { tenant: { equals: tenantId } },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      }).catch(() => ({ totalDocs: 0 }))
      hasMemberships = (tiers?.totalDocs ?? 0) > 0

      // Find primary non-system Space for this tenant
      const spacesRes = await payload.find({
        collection: 'spaces',
        where: {
          and: [
            { tenant: { equals: tenantId } },
            { isSystem: { not_equals: true } },
            { visibility: { not_equals: 'private' } },
          ],
        },
        sort: 'createdAt',
        limit: 5,
        depth: 0,
        overrideAccess: true,
      })

      const primarySpace =
        spacesRes.docs.find((s) => (s as { isMain?: boolean }).isMain) ||
        spacesRes.docs.find((s) => (s as { slug?: string }).slug !== 'ai-bus') ||
        spacesRes.docs[0]

      if (primarySpace) {
        spaceName = String((primarySpace as { name?: string }).name || 'Community Space')
        if ((primarySpace as { description?: string }).description) {
          spaceDescription = String((primarySpace as { description?: string }).description)
        }

        // Count space members
        const membersRes = await payload.count({
          collection: 'space-memberships',
          where: { space: { equals: primarySpace.id } },
          overrideAccess: true,
        }).catch(() => ({ totalDocs: 0 }))
        memberCount = membersRes.totalDocs || 0

        // Fetch channels for this space
        const chRes = await payload.find({
          collection: 'channels',
          where: { space: { equals: primarySpace.id } },
          sort: 'createdAt',
          limit: 25,
          depth: 0,
          overrideAccess: true,
        })

        channels = (chRes.docs as unknown as Array<Record<string, unknown>>)
          .filter((c) => !String(c.name || '').startsWith('dm-'))
          .map((c) => {
            const name = String(c.name || 'general')
            const type = String(c.type || 'general')
            return {
              id: String(c.id),
              name,
              description: String(c.description || ''),
              type,
              isPublicPreview: isPublicPreviewChannel(name, type),
            }
          })

        // Fetch recent messages only for safe public preview channels
        const previewChannelNames = channels
          .filter((c) => c.isPublicPreview)
          .map((c) => c.name)

        if (previewChannelNames.length > 0) {
          const msgRes = await payload.find({
            collection: 'messages',
            where: {
              and: [
                { space: { equals: primarySpace.id } },
                { channel: { in: previewChannelNames } },
              ],
            },
            sort: '-createdAt',
            limit: 40,
            depth: 1,
            overrideAccess: true,
          })

          for (const raw of msgRes.docs as unknown as Array<Record<string, unknown>>) {
            const chName = String(raw.channel || 'general')
            const text = extractMessageText(raw.content).trim()
            if (!text) continue
            const { authorName, isLeo, isPinned } = extractAuthorName(raw)
            if (!messagesByChannel[chName]) messagesByChannel[chName] = []
            if (messagesByChannel[chName].length < 10) {
              messagesByChannel[chName].push({
                id: String(raw.id),
                channel: chName,
                authorName,
                isLeo,
                isPinned,
                text,
                createdAt: String(raw.createdAt || new Date().toISOString()),
              })
            }
          }

          // Order oldest-to-newest within each channel, keeping pinned messages at top
          for (const chName of Object.keys(messagesByChannel)) {
            messagesByChannel[chName].sort((a, b) => {
              if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1
              return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
            })
          }
        }
      }
    } catch (err) {
      console.error('[SpacesRoute] Failed to load public preview:', err)
    }
  }

  // Fallback synthetic #welcome preview if the portal hasn't seeded channels yet
  if (channels.length === 0) {
    channels = [
      {
        id: 'welcome',
        name: 'welcome',
        description: 'Start here — pinned community guide & LEO greeter',
        type: 'announcements',
        isPublicPreview: true,
      },
      {
        id: 'announcements',
        name: 'announcements',
        description: 'Official updates and broadcasts',
        type: 'announcements',
        isPublicPreview: true,
      },
      {
        id: 'general',
        name: 'general',
        description: 'Open community discussion',
        type: 'general',
        isPublicPreview: true,
      },
    ]
  }

  const welcomeChannel = channels.find((c) => c.name === 'welcome')
  if (welcomeChannel && (!messagesByChannel['welcome'] || messagesByChannel['welcome'].length === 0)) {
    messagesByChannel['welcome'] = [
      {
        id: 'leo-welcome-pinned',
        channel: 'welcome',
        authorName: 'LEO — Community Greeter',
        isLeo: true,
        isPinned: true,
        text: buildWelcomeMessageContent(
          portalName,
          channels.map((c) => c.name),
        ),
        createdAt: new Date().toISOString(),
      },
    ]
  }

  return (
    <PublicSpacesPreview
      portalName={portalName}
      spaceName={spaceName}
      spaceDescription={spaceDescription}
      memberCount={memberCount}
      channels={channels}
      messagesByChannel={messagesByChannel}
      hasMemberships={hasMemberships}
    />
  )
}
