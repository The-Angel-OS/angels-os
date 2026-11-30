/**
 * Spaces Mentions, Email Copies & Guardian Angel Digest Helpers.
 *
 * Zero DB migrations — per-user, per-space email notification preferences are
 * persisted via SettingService under `{ entityName: 'SpaceEmailPrefs', entityId: spaceId }`,
 * keyed by `user:<userId>`.
 */
import type { Payload } from 'payload'

import { getSetting, getSettings, setSetting } from '@/services/SettingService'
import { resolveEmailSender } from '@/utilities/resolveEmailSender'
import { getServerSideURL } from '@/utilities/getURL'

export type SpaceEmailMode = 'off' | 'mentions' | 'all' | 'digest'

export const VALID_SPACE_EMAIL_MODES: readonly SpaceEmailMode[] = [
  'off',
  'mentions',
  'all',
  'digest',
] as const

export interface SpaceEmailPref {
  mode: SpaceEmailMode
  updatedAt: string
  lastDigestAt?: string | null
}

export interface MentionCandidate {
  userId: string
  name: string
  email?: string
  handle: string
}

export function isValidSpaceEmailMode(value: unknown): value is SpaceEmailMode {
  return (
    typeof value === 'string' &&
    (VALID_SPACE_EMAIL_MODES as readonly string[]).includes(value)
  )
}

export function toMentionHandle(name: string, email?: string): string {
  const base = (name || email?.split('@')[0] || 'member')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base || 'member'
}

/**
 * Extracts normalized `@handle` tokens from a chat message.
 * Ignores email addresses (requires start-of-string or whitespace/punctuation before `@`).
 */
export function parseMentions(text: string): string[] {
  if (!text) return []
  const found = new Set<string>()
  const re = /(?:^|[\s([{"'])@([a-zA-Z0-9][a-zA-Z0-9._-]{0,39})/g
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    const token = match[1]?.toLowerCase()
    if (token) found.add(token)
  }
  return Array.from(found)
}

/**
 * Matches parsed `@mentions` against a list of space members by handle, first name,
 * full slugified name, or email local part.
 */
export function matchMentionedMembers<
  T extends { userId: string | number; name?: string | null; email?: string | null },
>(mentions: string[], members: readonly T[]): T[] {
  if (mentions.length === 0 || members.length === 0) return []
  const mentionSet = new Set(mentions.map((m) => m.toLowerCase()))
  const matched: T[] = []
  for (const m of members) {
    const name = (m.name || '').trim()
    const email = (m.email || '').trim().toLowerCase()
    const emailLocal = email.includes('@') ? email.split('@')[0] : ''
    const fullHandle = toMentionHandle(name, email)
    const firstWord = name.split(/\s+/)[0]?.toLowerCase().replace(/[^a-z0-9._-]/g, '') || ''
    if (
      (fullHandle && mentionSet.has(fullHandle)) ||
      (emailLocal && mentionSet.has(emailLocal)) ||
      (firstWord && mentionSet.has(firstWord))
    ) {
      matched.push(m)
    }
  }
  return matched
}

export function parseSpaceEmailPref(raw: string | undefined): SpaceEmailPref {
  if (!raw) {
    return { mode: 'mentions', updatedAt: new Date(0).toISOString(), lastDigestAt: null }
  }
  try {
    const parsed = JSON.parse(raw) as Partial<SpaceEmailPref>
    return {
      mode: isValidSpaceEmailMode(parsed.mode) ? parsed.mode : 'mentions',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
      lastDigestAt: typeof parsed.lastDigestAt === 'string' ? parsed.lastDigestAt : null,
    }
  } catch {
    return { mode: 'mentions', updatedAt: new Date(0).toISOString(), lastDigestAt: null }
  }
}

export async function getUserSpaceEmailPref(
  payload: Payload,
  spaceId: number | string,
  userId: number | string,
): Promise<SpaceEmailPref> {
  const raw = await getSetting(
    payload,
    { entityName: 'SpaceEmailPrefs', entityId: String(spaceId) },
    `user:${userId}`,
  )
  return parseSpaceEmailPref(raw)
}

export async function setUserSpaceEmailPref(
  payload: Payload,
  params: {
    spaceId: number | string
    tenantId: number | string
    userId: number | string
    mode: SpaceEmailMode
    lastDigestAt?: string | null
  },
): Promise<SpaceEmailPref> {
  const existing = await getUserSpaceEmailPref(payload, params.spaceId, params.userId)
  const next: SpaceEmailPref = {
    mode: params.mode,
    updatedAt: new Date().toISOString(),
    lastDigestAt:
      params.lastDigestAt !== undefined ? params.lastDigestAt : existing.lastDigestAt ?? null,
  }
  await setSetting(
    payload,
    { entityName: 'SpaceEmailPrefs', entityId: String(params.spaceId), tenantId: params.tenantId },
    `user:${params.userId}`,
    JSON.stringify(next),
    { isPrivate: true },
  )
  return next
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Non-blocking email notification dispatcher called after a Spaces message is saved.
 * Sends email copies to members opted into `all`, plus members matched by `@mention`
 * whose preference is `mentions` (default) or `all`.
 */
export async function dispatchSpaceMessageEmails(
  payload: Payload,
  params: {
    spaceId: number | string
    spaceName: string
    channelSlug: string
    tenantId: number | string
    senderId: number | string
    senderName: string
    text: string
  },
): Promise<{ sent: number; skipped: number }> {
  const { spaceId, spaceName, channelSlug, tenantId, senderId, senderName, text } = params
  // Skip internal LEO DM channels and empty text
  if (!text.trim() || channelSlug.endsWith('-leo')) {
    return { sent: 0, skipped: 0 }
  }

  const mentions = parseMentions(text)
  const savedPrefs = await getSettings(
    payload,
    { entityName: 'SpaceEmailPrefs', entityId: String(spaceId) },
    { includePrivate: true },
  )

  const hasAllSubscriber = Object.values(savedPrefs).some((raw) => {
    const pref = parseSpaceEmailPref(raw)
    return pref.mode === 'all'
  })

  // Fast exit: nobody opted into `all` and no @mentions in the message
  if (!hasAllSubscriber && mentions.length === 0) {
    return { sent: 0, skipped: 0 }
  }

  const memberships = await payload.find({
    collection: 'space-memberships',
    where: {
      and: [
        { space: { equals: spaceId } },
        { status: { equals: 'active' } },
      ],
    },
    depth: 1,
    limit: 100,
    overrideAccess: true,
  })

  const members: Array<{ userId: string; name: string; email: string }> = []
  for (const doc of memberships.docs || []) {
    const userObj = (doc as unknown as { user?: { id?: number | string; name?: string; email?: string; isSystemUser?: boolean } | number | string }).user
    if (typeof userObj !== 'object' || !userObj?.id || !userObj.email || userObj.isSystemUser) continue
    if (String(userObj.id) === String(senderId)) continue
    members.push({
      userId: String(userObj.id),
      name: userObj.name || userObj.email.split('@')[0] || 'Member',
      email: userObj.email,
    })
  }

  if (members.length === 0) return { sent: 0, skipped: 0 }

  const mentionedSet = new Set(
    matchMentionedMembers(mentions, members).map((m) => m.userId),
  )

  const recipients: Array<{ email: string; name: string; reason: 'mention' | 'all' }> = []
  for (const m of members) {
    const pref = parseSpaceEmailPref(savedPrefs[`user:${m.userId}`])
    if (pref.mode === 'off' || pref.mode === 'digest') continue
    if (mentionedSet.has(m.userId)) {
      recipients.push({ email: m.email, name: m.name, reason: 'mention' })
    } else if (pref.mode === 'all') {
      recipients.push({ email: m.email, name: m.name, reason: 'all' })
    }
  }

  if (recipients.length === 0) return { sent: 0, skipped: members.length }

  const sender = await resolveEmailSender(payload, tenantId)
  const baseUrl = getServerSideURL()
  const replyUrl = `${baseUrl}/dashboard/spaces?space=${encodeURIComponent(String(spaceId))}&channel=${encodeURIComponent(channelSlug)}`
  const excerpt = text.trim().slice(0, 1200)

  let sent = 0
  for (const r of recipients) {
    try {
      const subject =
        r.reason === 'mention'
          ? `${senderName} mentioned you in #${channelSlug} (${spaceName})`
          : `New message in #${channelSlug} (${spaceName}) from ${senderName}`

      const html = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #111827;">
          <p style="font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; color: #6b7280; margin: 0 0 8px;">
            ${escapeHtml(spaceName)} · #${escapeHtml(channelSlug)}
          </p>
          <h2 style="font-size: 18px; margin: 0 0 16px;">
            ${r.reason === 'mention' ? `${escapeHtml(senderName)} mentioned you` : `New message from ${escapeHtml(senderName)}`}
          </h2>
          <div style="background: #f9fafb; border-left: 3px solid #6366f1; padding: 14px 16px; border-radius: 6px; white-space: pre-wrap; font-size: 14px; line-height: 1.5;">
            ${escapeHtml(excerpt)}
          </div>
          <p style="margin: 20px 0 0;">
            <a href="${replyUrl}" style="display: inline-block; background: #111827; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-size: 13px; font-weight: 600;">
              Reply in Space →
            </a>
          </p>
          <p style="margin-top: 24px; font-size: 11px; color: #9ca3af;">
            You received this because your email preference for ${escapeHtml(spaceName)} is set to <strong>${r.reason === 'mention' ? '@mentions' : 'All messages'}</strong>. Change it anytime via the mail icon in the Space header.
          </p>
        </div>
      `
      await sender.sendEmail({
        to: r.email,
        subject,
        html,
        text: `${senderName} in #${channelSlug} (${spaceName}):\n\n${excerpt}\n\nReply in Space: ${replyUrl}`,
      })
      sent++
    } catch (err) {
      console.warn('[spacesNotifications] email send failed:', err instanceof Error ? err.message : err)
    }
  }

  return { sent, skipped: members.length - sent }
}

export interface DigestMessageItem {
  spaceId: string
  spaceName: string
  channelSlug: string
  authorName: string
  text: string
  createdAt: string
}

export function buildSpacesDigestHtml(params: {
  userName: string
  items: DigestMessageItem[]
  baseUrl: string
}): { subject: string; html: string; text: string } {
  const { userName, items, baseUrl } = params
  const count = items.length
  const spaceNames = Array.from(new Set(items.map((i) => i.spaceName)))
  const subject = `Your Guardian Angel Spaces Digest — ${count} update${count === 1 ? '' : 's'} across ${spaceNames.slice(0, 2).join(', ')}${spaceNames.length > 2 ? ` +${spaceNames.length - 2}` : ''}`

  const rowsHtml = items
    .slice(0, 40)
    .map((item) => {
      const link = `${baseUrl}/dashboard/spaces?space=${encodeURIComponent(item.spaceId)}&channel=${encodeURIComponent(item.channelSlug)}`
      return `
        <div style="border-bottom: 1px solid #e5e7eb; padding: 12px 0;">
          <div style="font-size: 11px; color: #6b7280; margin-bottom: 4px;">
            <strong>${escapeHtml(item.spaceName)}</strong> · #${escapeHtml(item.channelSlug)} · ${escapeHtml(item.authorName)}
          </div>
          <div style="font-size: 13px; color: #111827; line-height: 1.5; white-space: pre-wrap;">${escapeHtml(item.text.slice(0, 280))}${item.text.length > 280 ? '…' : ''}</div>
          <div style="margin-top: 6px;"><a href="${link}" style="font-size: 12px; color: #4f46e5; text-decoration: none;">Open thread →</a></div>
        </div>
      `
    })
    .join('')

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 620px; margin: 0 auto; padding: 24px; color: #111827;">
      <p style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #6366f1; font-weight: 600; margin: 0 0 6px;">
        Angel OS · Guardian Digest
      </p>
      <h2 style="font-size: 20px; margin: 0 0 12px;">Hi ${escapeHtml(userName)}, here is what happened in your Spaces</h2>
      <p style="font-size: 13px; color: #4b5563; margin: 0 0 18px;">
        ${count} new message${count === 1 ? '' : 's'} since your last digest.
      </p>
      ${rowsHtml}
      <p style="margin: 22px 0 0;">
        <a href="${baseUrl}/dashboard/spaces" style="display: inline-block; background: #111827; color: #ffffff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-size: 13px; font-weight: 600;">
          Open Spaces →
        </a>
      </p>
    </div>
  `

  const text = [
    `Angel OS Guardian Digest for ${userName} (${count} updates):`,
    '',
    ...items.slice(0, 40).map(
      (i) => `[${i.spaceName} #${i.channelSlug}] ${i.authorName}: ${i.text.slice(0, 240)}`,
    ),
    '',
    `Open Spaces: ${baseUrl}/dashboard/spaces`,
  ].join('\n')

  return { subject, html, text }
}
