import type { CollectionAfterChangeHook, CollectionBeforeChangeHook, PayloadRequest } from 'payload'
import { detachedReq } from '@/utilities/detachedReq'
import { computeEmbedUrl } from '@/utilities/computeEmbedUrl'
import { generateImage } from '@/utilities/imageGeneration'

/**
 * Fill in the SEO description from the post's own body when the author left it
 * blank — and trim the title while we're here.
 *
 * Also auto-fetches and uploads the YouTube video thumbnail into `Media` and
 * assigns `meta.image` when `sourceType === 'youtube'` (or `sourceUrl` is a
 * YouTube URL) and `meta.image` is blank, so YouTube posts always have a
 * thumbnail in post lists and Related Posts without manual screenshotting.
 *
 * @see src/collections/Posts/index.ts
 */

/** Meta descriptions are truncated by search engines around 160 characters. */
const MAX_DESCRIPTION = 155

/**
 * Download a YouTube video's thumbnail (trying maxresdefault -> hqdefault)
 * and store it in Payload's `media` collection (R2), returning the Media ID.
 */
export async function ensureYouTubeThumbnailMedia(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload: any,
  videoId: string,
  title: string,
  tenantId: number | string | { id: number } | null | undefined,
  req: PayloadRequest,
): Promise<number | string | null> {
  const tenant = Number(typeof tenantId === 'object' ? tenantId?.id : tenantId)
  if (!payload || !videoId || !Number.isSafeInteger(tenant) || tenant <= 0) return null

  const filename = `yt-${videoId}.jpg`

  // 1. Reuse existing media doc if we already downloaded this video's thumbnail
  try {
    const existing = await payload.find({
      collection: 'media',
      where: { filename: { equals: filename }, tenant: { equals: tenant } },
      req,
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    if (existing?.docs?.[0]?.id) {
      return existing.docs[0].id
    }
  } catch {
    // Continue to download
  }

  // 2. Fetch thumbnail from YouTube (maxresdefault -> sddefault -> hqdefault)
  const candidateUrls = [
    `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  ]

  let imageBuffer: Buffer | null = null
  for (const url of candidateUrls) {
    try {
      const res = await fetch(url)
      if (res.ok) {
        const arrayBuf = await res.arrayBuffer()
        if (arrayBuf.byteLength > 1000) {
          imageBuffer = Buffer.from(arrayBuf)
          break
        }
      }
    } catch {
      // Try next resolution
    }
  }

  if (!imageBuffer) return null

  // 3. Create Media document in Payload
  try {
    const created = await payload.create({
      collection: 'media',
      req,
      data: {
        alt: title || `YouTube thumbnail (${videoId})`,
        tenant,
      },
      file: {
        data: imageBuffer,
        mimetype: 'image/jpeg',
        name: filename,
        size: imageBuffer.byteLength,
      },
      overrideAccess: true,
    })
    return created?.id ?? null
  } catch {
    return null
  }
}

/**
 * Pull readable prose out of a Lexical richText tree.
 *
 * Depth-first over `children`, collecting `text` nodes. Deliberately structural
 * rather than a typed walk: the body is a blocks field holding several block
 * shapes, each with richText somewhere different, and a recursive scan handles
 * all of them without knowing any of their names.
 */
export function extractText(node: unknown, out: string[] = [], budget = 400): string[] {
  if (out.join(' ').length >= budget) return out
  if (Array.isArray(node)) {
    for (const child of node) extractText(child, out, budget)
    return out
  }
  if (!node || typeof node !== 'object') return out

  const n = node as Record<string, unknown>
  if (typeof n.text === 'string' && n.text.trim()) out.push(n.text.trim())
  for (const key of ['root', 'children', 'columns', 'richText', 'layout', 'content']) {
    if (n[key]) extractText(n[key], out, budget)
  }
  return out
}

/** First ~155 characters of real prose, cut at a word boundary. */
export function summarize(layout: unknown): string {
  const text = extractText(layout).join(' ').replace(/\s+/g, ' ').trim()
  if (!text) return ''
  if (text.length <= MAX_DESCRIPTION) return text

  const cut = text.slice(0, MAX_DESCRIPTION)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > 60 ? cut.slice(0, lastSpace) : cut).replace(/[,;:.\s]+$/, '')}…`
}

export const fillMetaFromContent: CollectionBeforeChangeHook = async ({ data, req, operation, originalDoc }) => {
  if (!data) return data

  if (typeof data.title === 'string') {
    const trimmed = data.title.trim()
    if (trimmed) data.title = trimmed
  }

  // Ensure newly created posts automatically include a Comments block at the bottom
  // of their layout unless one was already placed explicitly.
  if (operation === 'create' && Array.isArray(data.layout) && data.layout.length > 0) {
    const hasComments = (data.layout as Array<{ blockType?: string }>).some(
      (b) => b && b.blockType === 'comments',
    )
    if (!hasComments) {
      data.layout = [...data.layout, { blockType: 'comments', heading: 'Comments' }]
    }
  }

  const meta = { ...((data.meta ?? {}) as Record<string, unknown>) }
  let metaChanged = false

  const existingDesc = typeof meta.description === 'string' ? meta.description.trim() : ''
  if (!existingDesc) {
    const summary = summarize(data.layout)
    if (summary) {
      meta.description = summary
      metaChanged = true
    }
  }

  // Auto-populate meta.image from YouTube thumbnail when blank
  const hasSourceUrl = typeof data.sourceUrl === 'string' && Boolean(data.sourceUrl.trim())
  if (!meta.image && hasSourceUrl) {
    const embed = computeEmbedUrl(data.sourceUrl)
    if (embed.provider === 'youtube' && embed.videoId && req?.payload) {
      const mediaId = await ensureYouTubeThumbnailMedia(
        req.payload,
        embed.videoId,
        typeof data.title === 'string' ? data.title : embed.videoId,
        data.tenant ?? originalDoc?.tenant,
        req,
      )
      if (mediaId) {
        meta.image = mediaId
        metaChanged = true
      }
    }
  }

  // When hero has media attached but type was left as 'none' or 'lowImpact' (which renders no image),
  // promote non-video posts to 'mediumImpact' so the header image actually renders.
  const heroObj = (data.hero && typeof data.hero === 'object' ? data.hero : null) as
    | Record<string, unknown>
    | null
  if (!hasSourceUrl && heroObj?.media && (!heroObj.type || heroObj.type === 'none' || heroObj.type === 'lowImpact')) {
    data.hero = {
      ...heroObj,
      type: 'mediumImpact',
    }
  }

  if (metaChanged) {
    data.meta = meta
  }

  return data
}

/**
 * Non-blocking afterChange hook: generates & attaches a 16:9 editorial R2 cover
 * (`hero.media` + `meta.image` with `hero.type = 'mediumImpact'`) in the background
 * when a published non-video post has neither a hero image nor a meta image.
 * Running afterChange prevents 10s image generation from colliding with Payload Admin autosave!
 */
export const ensurePostCoverAfterChange: CollectionAfterChangeHook = async ({ doc, req }) => {
  try {
    const ctx = (req?.context || {}) as Record<string, unknown>
    if (ctx.skipAutoCover || ctx.disableRevalidate) return doc
    if (!doc || doc._status !== 'published') return doc

    const hasSourceUrl = typeof doc.sourceUrl === 'string' && Boolean(doc.sourceUrl.trim())
    if (hasSourceUrl) return doc

    const hasMetaImage = Boolean(doc.meta?.image)
    const hasHeroMedia = Boolean(doc.hero?.media)
    if (hasMetaImage || hasHeroMedia) return doc

    const title = typeof doc.title === 'string' ? doc.title.trim() : ''
    if (!title || !req?.payload) return doc

    const payload = req.payload
    const docId = doc.id
    const desc = typeof doc.meta?.description === 'string' ? doc.meta.description.slice(0, 180) : ''
    const tenantNum =
      typeof doc.tenant === 'object' && doc.tenant !== null
        ? Number((doc.tenant as { id?: number | string }).id)
        : Number(doc.tenant)

    // Fire-and-forget background generation so Admin save returns immediately
    void (async () => {
      try {
        const gen = await generateImage(
          {
            prompt: `Editorial widescreen header illustration for "${title}". ${desc}`,
            autoUpload: true,
            ...(Number.isFinite(tenantNum) && tenantNum > 0 ? { tenantId: tenantNum } : {}),
            enhancementContext: {
              brandStyle:
                'cinematic 16:9 editorial journalism photography, moody atmospheric palette, no text, no watermarks',
            },
          },
          payload,
        )
        if (gen.success && gen.mediaId) {
          await payload.update({
            collection: 'posts',
            id: docId,
            data: {
              hero: {
                ...(doc.hero && typeof doc.hero === 'object' ? doc.hero : {}),
                type: 'mediumImpact',
                media: gen.mediaId,
              },
              meta: {
                ...(doc.meta && typeof doc.meta === 'object' ? doc.meta : {}),
                image: gen.mediaId,
              },
            } as never,
            req: detachedReq(req),
            context: { skipAutoCover: true },
            overrideAccess: true,
          })
        }
      } catch {
        // Non-fatal background cover generation
      }
    })()
  } catch {
    // Non-fatal
  }
  return doc
}
