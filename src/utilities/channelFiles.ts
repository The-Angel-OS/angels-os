/**
 * Unified Channel Files & Images Extractor (used by FilesBrowser applet)
 *
 * Collects every uploaded file AND LEO-generated / inline image from a list of
 * Payload Message docs:
 *  1. `msg.attachments` (populated Media object, numeric media ID, or direct url)
 *  2. `msg.content.images` (structured user-uploaded images sent to LEO)
 *  3. Markdown images `![alt](url)` inside message text
 *  4. Direct media/image URLs (`/api/media/file/...`, `/media/...`, `https://...png|jpg|webp|gif|svg|pdf`)
 *
 * Deduplicates by URL per message and resolves numeric deep-link channel IDs
 * (e.g. `/dashboard/spaces/6/79`) back to the real channel slug.
 */

export interface ExtractedFileItem {
  key: string
  url: string
  filename: string
  mimeType: string
  filesize?: number
  caption?: string
  messageId: string
  messageSnippet: string
  authorName: string
  createdAt: string
  isImage: boolean
  channelSlug: string
}

const IMAGE_EXT_REGEX = /\.(?:png|jpe?g|webp|gif|svg|avif)(?:[?#].*)?$/i
const MARKDOWN_IMAGE_REGEX = /!\[([^\]]*)\]\(([^)\s]+)\)/g
const INLINE_MEDIA_URL_REGEX =
  /(?:https?:\/\/[^\s"'<>)]+\.(?:png|jpe?g|webp|gif|svg|avif|pdf)(?:\?[^\s"'<>)]*)?|(?:\/api\/media\/file\/|\/media\/)[^\s"'<>)]+)/gi

function extractMessageText(content: unknown): string {
  if (typeof content === 'string') return content
  if (content && typeof content === 'object') {
    const c = content as Record<string, unknown>
    if (typeof c.text === 'string') return c.text
    if (typeof c.body === 'string') return c.body
  }
  return ''
}

function filenameFromUrl(url: string, fallback = 'image'): string {
  try {
    const clean = url.split('?')[0]?.split('#')[0] || ''
    const last = clean.split('/').filter(Boolean).pop()
    if (last && last.length <= 120) return decodeURIComponent(last)
  } catch {
    /* ignore malformed URI */
  }
  return fallback
}

function inferMimeType(url: string, explicitMime?: string): string {
  if (explicitMime) return explicitMime
  const lower = (url.split('?')[0] || '').toLowerCase()
  if (lower.endsWith('.png')) return 'image/png'
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.gif')) return 'image/gif'
  if (lower.endsWith('.svg')) return 'image/svg+xml'
  if (lower.endsWith('.avif')) return 'image/avif'
  if (lower.endsWith('.pdf')) return 'application/pdf'
  if (lower.includes('/api/media/file/')) return 'image/png'
  return ''
}

function resolveAuthorName(msg: Record<string, unknown>): string {
  const author = msg.author as Record<string, unknown> | null
  if (author && typeof author === 'object') {
    const name = (author.name as string) || (author.email as string)
    if (name) return name
  }
  const contentObj =
    msg.content && typeof msg.content === 'object' ? (msg.content as Record<string, unknown>) : null
  const meta =
    contentObj?.metadata && typeof contentObj.metadata === 'object'
      ? (contentObj.metadata as Record<string, unknown>)
      : null
  if (typeof meta?.agentName === 'string' && meta.agentName.trim()) {
    return meta.agentName.trim()
  }
  if (msg.messageType === 'ai_agent') return 'LEO'
  return 'Unknown'
}

/**
 * Resolve a channel slug when the route param may still be a numeric channel ID
 * (e.g. `/dashboard/spaces/6/79` → `'leo'`).
 */
export function resolveChannelSlugParam(
  channelSlug: string | undefined,
  channels?: Array<{ id?: string | number; slug?: string }>,
): string | undefined {
  if (!channelSlug) return undefined
  if (!channels || channels.length === 0) return channelSlug
  const bySlug = channels.find((c) => c.slug === channelSlug)
  if (bySlug?.slug) return bySlug.slug
  const byId = channels.find((c) => c.id != null && String(c.id) === String(channelSlug))
  return byId?.slug || channelSlug
}

export function extractFilesFromMessages(
  docs: Array<Record<string, unknown>>,
  fallbackChannelSlug = '',
): ExtractedFileItem[] {
  const collected: ExtractedFileItem[] = []

  for (const msg of docs) {
    const msgId = String(msg.id ?? '')
    const authorName = resolveAuthorName(msg)
    const fullText = extractMessageText(msg.content)
    const snippet = fullText.slice(0, 80)
    const msgChannel = typeof msg.channel === 'string' ? msg.channel : fallbackChannelSlug
    const createdAt = String(msg.createdAt || '')

    const seenInMsg = new Set<string>()
    let itemCounter = 0

    const pushItem = (raw: {
      url: string
      filename?: string
      mimeType?: string
      filesize?: number
      caption?: string
      forceImage?: boolean
    }) => {
      const cleanUrl = raw.url.trim()
      if (!cleanUrl || seenInMsg.has(cleanUrl)) return
      seenInMsg.add(cleanUrl)
      const mimeType = inferMimeType(cleanUrl, raw.mimeType)
      const isImage =
        Boolean(raw.forceImage) ||
        mimeType.startsWith('image/') ||
        IMAGE_EXT_REGEX.test(cleanUrl)
      collected.push({
        key: `${msgId}-${itemCounter++}`,
        url: cleanUrl,
        filename: raw.filename || filenameFromUrl(cleanUrl, isImage ? 'image.png' : 'file'),
        mimeType,
        filesize: raw.filesize,
        caption: raw.caption,
        messageId: msgId,
        messageSnippet: snippet,
        authorName,
        createdAt,
        isImage,
        channelSlug: msgChannel,
      })
    }

    // 1. Payload `msg.attachments` array (populated Media object, numeric ID, or direct url)
    if (Array.isArray(msg.attachments)) {
      for (const att of msg.attachments as Array<Record<string, unknown>>) {
        const media = att?.media as Record<string, unknown> | number | string | null | undefined
        if (media && typeof media === 'object') {
          const url =
            (media.url as string) ||
            (media.filename ? `/api/media/file/${media.filename as string}` : '')
          if (url) {
            pushItem({
              url,
              filename: (media.filename as string) || undefined,
              mimeType: (media.mimeType as string) || undefined,
              filesize: media.filesize as number | undefined,
              caption: (att.caption as string) || (media.alt as string) || undefined,
            })
          }
        } else if (typeof media === 'number' || (typeof media === 'string' && /^\d+$/.test(media))) {
          pushItem({
            url: `/api/media/file/${media}`,
            caption: (att.caption as string) || undefined,
            forceImage: true,
          })
        } else if (typeof att?.url === 'string' && att.url) {
          pushItem({
            url: att.url,
            filename: (att.filename as string) || undefined,
            mimeType: (att.mimeType as string) || undefined,
            caption: (att.caption as string) || undefined,
          })
        }
      }
    }

    // 2. Structured `msg.content.images` array (uploaded to LEO or generated by tools)
    const contentObj =
      msg.content && typeof msg.content === 'object' ? (msg.content as Record<string, unknown>) : null
    if (contentObj && Array.isArray(contentObj.images)) {
      for (const img of contentObj.images as Array<Record<string, unknown>>) {
        const url =
          (typeof img?.url === 'string' && img.url) ||
          (img?.mediaId != null ? `/api/media/file/${img.mediaId}` : '')
        if (url) {
          pushItem({
            url,
            caption: (img.alt as string) || undefined,
            forceImage: true,
          })
        }
      }
    }

    // 3. Markdown images `![alt](url)` in message text (LEO generated images)
    if (fullText) {
      MARKDOWN_IMAGE_REGEX.lastIndex = 0
      let mdMatch: RegExpExecArray | null
      while ((mdMatch = MARKDOWN_IMAGE_REGEX.exec(fullText)) !== null) {
        const alt = mdMatch[1]?.trim() || undefined
        const url = mdMatch[2]?.trim() || ''
        if (url) {
          pushItem({ url, caption: alt, forceImage: true })
        }
      }

      // 4. Bare media/image URLs in message text (e.g., `URL: https://...r2.dev/...png` or `/api/media/file/...`)
      INLINE_MEDIA_URL_REGEX.lastIndex = 0
      let urlMatch: RegExpExecArray | null
      while ((urlMatch = INLINE_MEDIA_URL_REGEX.exec(fullText)) !== null) {
        const url = (urlMatch[0] || '').replace(/[.,;:]+$/, '')
        if (url) {
          pushItem({ url })
        }
      }
    }
  }

  return collected
}
