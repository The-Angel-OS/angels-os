/**
 * Sprint I — Community Spaces Moat Utilities
 *
 * Pure helpers + idempotent server-side welcome thread seeder:
 *  - Safe YouTube video ID extraction for inline Space embeds
 *  - Public preview channel classifier (Circle/Skool-style discovery)
 *  - Auto-pinned #welcome thread + LEO Community Greeter seeder (zero DB migrations)
 */
import type { Payload, PayloadRequest } from 'payload'

/** Channels safe to show in read-only public preview on /spaces for unauthenticated visitors. */
export const PUBLIC_PREVIEW_CHANNEL_NAMES = new Set([
  'welcome',
  'announcements',
  'general',
  'community',
  'content-updates',
])

const YOUTUBE_ID_REGEX =
  /(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^\s#&]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?:[?&#/\s]|$)/gi

/**
 * Extract unique, valid 11-character YouTube video IDs from message text.
 * Bounded to `max` (default 2) embeds per message to keep chat feeds fast.
 */
export function extractYouTubeVideoIds(text: string | null | undefined, max = 2): string[] {
  if (!text || typeof text !== 'string') return []
  const ids: string[] = []
  const seen = new Set<string>()
  YOUTUBE_ID_REGEX.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = YOUTUBE_ID_REGEX.exec(text)) !== null) {
    const id = match[1]
    if (id && !seen.has(id)) {
      seen.add(id)
      ids.push(id)
      if (ids.length >= max) break
    }
  }
  return ids
}

/**
 * Determine whether a channel is eligible for read-only public preview on `/spaces`.
 * Private, DM, system, support, and premium channels are always excluded.
 */
export function isPublicPreviewChannel(
  channelName: string | null | undefined,
  channelType?: string | null,
): boolean {
  const name = (channelName || '').trim().toLowerCase()
  if (!name) return false
  if (
    name.startsWith('dm-') ||
    name.includes('private') ||
    name.includes('premium') ||
    name.includes('admin') ||
    name.includes('system') ||
    name.includes('error') ||
    name.includes('orders') ||
    name.includes('bookings')
  ) {
    return false
  }
  if (channelType === 'support' || channelType === 'team' || channelType === 'inventory') {
    return false
  }
  return PUBLIC_PREVIEW_CHANNEL_NAMES.has(name) || channelType === 'announcements'
}

/**
 * Build the auto-pinned #welcome message authored by LEO Community Greeter.
 */
export function buildWelcomeMessageContent(
  portalName: string,
  channelNames: string[] = [],
): string {
  const cleanName = (portalName || 'this community').trim()
  const listed = channelNames
    .filter((c) => c && c !== 'welcome')
    .slice(0, 5)
    .map((c) => `• **#${c}**`)
    .join('\n')

  return [
    `Welcome to **${cleanName}**!`,
    '',
    `I'm **LEO**, your AI Community Greeter and guide. Every Space on Angel OS is 100% member-owned — no algorithms hiding posts and no noisy third-party feeds.`,
    listed ? `\n**Where to jump in:**\n${listed}` : '',
    '',
    `**Pro tip:** Mention **@LEO** or ask a question anytime and I'll search this portal's live archive, posts, and transcripts to point you straight to the answer.`,
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n')
}

/**
 * Idempotently ensure a pinned LEO Community Greeter message exists in `#welcome`.
 * Safe to call repeatedly — does nothing if `#welcome` already has at least one message.
 */
export async function ensureWelcomeThread(
  payload: Payload,
  opts: {
    spaceId: number | string
    tenantId: number | string
    portalName?: string
    channelNames?: string[]
    req?: PayloadRequest
  },
): Promise<{ created: boolean; messageId?: number | string }> {
  const { spaceId, tenantId, portalName, channelNames = [], req } = opts
  const reqOpt = req ? { req } : {}

  try {
    const existing = await payload.find({
      collection: 'messages',
      where: {
        and: [
          { space: { equals: spaceId } },
          { channel: { equals: 'welcome' } },
        ],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
      ...reqOpt,
    })

    if (existing.docs && existing.docs.length > 0) {
      return { created: false, messageId: existing.docs[0]?.id }
    }

    let resolvedPortalName = portalName
    if (!resolvedPortalName) {
      try {
        const tenantDoc = await payload.findByID({
          collection: 'tenants',
          id: tenantId as number,
          depth: 0,
          overrideAccess: true,
          ...reqOpt,
        })
        resolvedPortalName =
          (tenantDoc as { branding?: { siteName?: string }; name?: string })?.branding?.siteName ||
          (tenantDoc as { name?: string })?.name ||
          'Community'
      } catch {
        resolvedPortalName = 'Community'
      }
    }

    const text = buildWelcomeMessageContent(resolvedPortalName, channelNames)

    const created = await payload.create({
      collection: 'messages',
      data: {
        space: spaceId as number,
        tenant: tenantId as number,
        channel: 'welcome',
        messageType: 'ai_agent',
        content: {
          type: 'text',
          text,
          metadata: {
            pinned: true,
            isLeoGreeter: true,
            authorName: 'LEO — Community Greeter',
          },
        },
      } as Record<string, unknown>,
      depth: 0,
      overrideAccess: true,
      ...reqOpt,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    } as any)

    return { created: true, messageId: created.id }
  } catch (err) {
    payload.logger?.warn?.(
      `[spacesMoat] ensureWelcomeThread skipped for space ${spaceId}: ${err instanceof Error ? err.message : String(err)}`,
    )
    return { created: false }
  }
}
