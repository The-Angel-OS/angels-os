import type { PayloadHandler, PayloadRequest } from 'payload'

/**
 * Spaces Punchlist #20.1 — Persisted Emoji Reactions on Messages
 *
 *   POST /api/chat/react
 *   Body: { messageId: number | string, emoji: string }
 *
 * Toggles the authenticated user's ID in `message.content.metadata.reactions[emoji]`
 * (zero DB migrations — persisted inside the existing `messages.content` JSON column).
 */

export const ALLOWED_REACTION_EMOJIS = ['👍', '🔥', '❤️', '🙌', '🎉'] as const
const ALLOWED_SET = new Set<string>(ALLOWED_REACTION_EMOJIS)

export function toggleReactionMap(
  current: Record<string, string[]> | undefined,
  emoji: string,
  userId: string,
): Record<string, string[]> {
  const next: Record<string, string[]> = {}
  if (current && typeof current === 'object') {
    for (const [k, v] of Object.entries(current)) {
      if (Array.isArray(v) && v.length > 0) {
        next[k] = v.map(String)
      }
    }
  }
  const existing = next[emoji] ? [...next[emoji]] : []
  const idx = existing.indexOf(userId)
  if (idx >= 0) {
    existing.splice(idx, 1)
  } else {
    existing.push(userId)
  }
  if (existing.length > 0) {
    next[emoji] = existing
  } else {
    delete next[emoji]
  }
  return next
}

export const chatReactHandler: PayloadHandler = async (req: PayloadRequest) => {
  const user = req.user
  if (!user?.id) {
    return Response.json({ message: 'Authentication required.' }, { status: 401 })
  }

  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON body.' }, { status: 400 })
  }

  const rawId = body.messageId
  const emoji = String(body.emoji || '').trim()
  if (rawId === undefined || rawId === null || rawId === '') {
    return Response.json({ message: '`messageId` is required.' }, { status: 400 })
  }
  if (!ALLOWED_SET.has(emoji)) {
    return Response.json({ message: `Unsupported reaction emoji: ${emoji}` }, { status: 400 })
  }

  const msgId: string | number =
    typeof rawId === 'number'
      ? rawId
      : /^\d+$/.test(String(rawId))
        ? Number(rawId)
        : String(rawId)

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let doc: any
  try {
    doc = await req.payload.findByID({
      collection: 'messages',
      id: msgId,
      depth: 0,
      overrideAccess: true,
      req,
    })
  } catch {
    return Response.json({ message: 'Message not found.' }, { status: 404 })
  }
  if (!doc) {
    return Response.json({ message: 'Message not found.' }, { status: 404 })
  }

  const rawContent = doc.content
  const contentObj: Record<string, unknown> =
    rawContent && typeof rawContent === 'object'
      ? { ...(rawContent as Record<string, unknown>) }
      : { text: typeof rawContent === 'string' ? rawContent : '' }

  const prevMeta =
    contentObj.metadata && typeof contentObj.metadata === 'object'
      ? { ...(contentObj.metadata as Record<string, unknown>) }
      : {}

  const reactions = toggleReactionMap(
    prevMeta.reactions as Record<string, string[]> | undefined,
    emoji,
    String(user.id),
  )

  contentObj.metadata = {
    ...prevMeta,
    reactions,
  }

  await req.payload.update({
    collection: 'messages',
    id: doc.id,
    data: { content: contentObj } as never,
    depth: 0,
    overrideAccess: true,
    req,
  })

  return Response.json({ ok: true, messageId: String(doc.id), reactions })
}
