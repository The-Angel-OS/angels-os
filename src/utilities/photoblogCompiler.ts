/**
 * Photoblog & Gallery Compiler — turns auto-synced `#photos` into a Draft Post
 * (or appends a native photo gallery section onto an existing Post).
 *
 * Strictly excludes receipts, fuel pumps, odometer shots, and CDL documents so
 * private logs never leak into a public blog draft. Uses only native Payload
 * `content` (h2/paragraph — never h1) and `mediaBlock` blocks (zero DB migrations).
 */
import type { Payload } from 'payload'
import { createHeadingNode, createLexicalContent, createParagraphNode } from '@/utilities/lexicalHelpers'

const EXCLUDED_KINDS = new Set(['receipt', 'fuel_pump', 'odometer', 'cdl_doc'])

export interface PhotoblogPhoto {
  mediaId: number | string
  caption: string
  createdAt: string
}

export interface CompilePhotoblogInput {
  tenantId: number | string
  userId?: number | string
  channelSlug?: string
  startIso?: string
  endIso?: string
  topic?: string
  title?: string
  existingPostId?: number | string
  maxPhotos?: number
}

export interface CompilePhotoblogResult {
  ok: boolean
  mode: 'created_draft' | 'appended_to_post'
  postId: number | string
  slug: string
  title: string
  photoCount: number
  channelUsed: string
  editUrl: string
  error?: string
}

function slugifyTitle(raw: string): string {
  const base = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `${base || 'photoblog'}-${Date.now().toString(36)}`
}

async function draftNarrativeWithGemini(
  photos: PhotoblogPhoto[],
  topic?: string,
  explicitTitle?: string,
): Promise<{ title: string; intro: string[] }> {
  const dateLabel = new Date().toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
  const fallbackTitle = explicitTitle?.trim() || (topic?.trim() ? `${topic.trim()} — ${dateLabel}` : `Photo Journal — ${dateLabel}`)
  const fallbackIntro = [
    topic?.trim()
      ? `Snapshots from ${topic.trim()} on ${dateLabel} (${photos.length} photo${photos.length === 1 ? '' : 's'}).`
      : `A quick photo update from ${dateLabel} featuring ${photos.length} moment${photos.length === 1 ? '' : 's'} captured on the road.`,
  ]

  const apiKey = process.env.GOOGLE_AI_API_KEY
  if (!apiKey) return { title: fallbackTitle, intro: fallbackIntro }

  try {
    const model = process.env.GOOGLE_MODEL || 'gemini-2.5-flash'
    const photoLines = photos
      .map((p, i) => `${i + 1}. [${new Date(p.createdAt).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}] ${p.caption || 'Photo'}`)
      .join('\n')

    const prompt = `Write a warm, concise travel/community photoblog intro based on these captured photos.
Topic hint: ${topic || 'Everyday photo journal'}
Preferred title (optional): ${explicitTitle || 'auto-generate a catchy short title'}
Photos (${photos.length}):
${photoLines}

Return STRICT JSON only (no markdown fences):
{
  "title": "short engaging post title (under 70 chars)",
  "paragraphs": ["paragraph 1 (2-3 sentences)", "paragraph 2 (optional 1-2 sentences)"]
}`

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.5,
            maxOutputTokens: 350,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(15_000),
      },
    )
    if (!res.ok) return { title: fallbackTitle, intro: fallbackIntro }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
    }
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim()
    if (!text) return { title: fallbackTitle, intro: fallbackIntro }
    const parsed = JSON.parse(text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim()) as {
      title?: string
      paragraphs?: string[]
    }
    const title = explicitTitle?.trim() || (typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim().slice(0, 90) : fallbackTitle)
    const intro = Array.isArray(parsed.paragraphs)
      ? parsed.paragraphs.map((p) => String(p).trim()).filter(Boolean).slice(0, 3)
      : fallbackIntro
    return { title, intro: intro.length ? intro : fallbackIntro }
  } catch {
    return { title: fallbackTitle, intro: fallbackIntro }
  }
}

async function queryChannelPhotos(
  payload: Payload,
  tenantId: number | string,
  channelSlug: string,
  startIso: string,
  endIso: string,
  limit: number,
): Promise<PhotoblogPhoto[]> {
  const res = await payload.find({
    collection: 'messages' as any,
    where: {
      and: [
        { tenant: { equals: Number(tenantId) } },
        { channel: { equals: channelSlug } },
        { createdAt: { greater_than_equal: startIso } },
        { createdAt: { less_than_equal: endIso } },
      ],
    },
    sort: 'createdAt',
    limit: Math.min(Math.max(limit * 2, 20), 100),
    depth: 0,
    overrideAccess: true,
  })

  const seen = new Set<string>()
  const out: PhotoblogPhoto[] = []

  for (const doc of (res.docs || []) as any[]) {
    const meta = doc?.content?.metadata || {}
    if (meta.kind && EXCLUDED_KINDS.has(String(meta.kind))) continue

    const mediaIds: Array<{ id: number | string; caption: string }> = []
    if (Array.isArray(doc?.attachments)) {
      for (const att of doc.attachments) {
        const id = typeof att?.media === 'object' && att?.media ? att.media.id : att?.media
        if (id != null) {
          mediaIds.push({ id, caption: String(att?.caption || doc?.content?.text || '').slice(0, 180) })
        }
      }
    }
    if (mediaIds.length === 0 && meta.mediaId != null) {
      mediaIds.push({ id: meta.mediaId, caption: String(doc?.content?.text || '').slice(0, 180) })
    }

    for (const item of mediaIds) {
      const k = String(item.id)
      if (seen.has(k)) continue
      seen.add(k)
      out.push({
        mediaId: item.id,
        caption: item.caption.replace(/\*\*/g, '').replace(/\n+/g, ' ').trim(),
        createdAt: String(doc?.createdAt || new Date().toISOString()),
      })
      if (out.length >= limit) return out
    }
  }

  return out
}

export async function compilePhotoblog(
  payload: Payload,
  input: CompilePhotoblogInput,
): Promise<CompilePhotoblogResult> {
  const maxPhotos = Math.min(Math.max(Number(input.maxPhotos) || 20, 1), 40)
  const now = new Date()
  const startOfDay = new Date(now)
  startOfDay.setHours(0, 0, 0, 0)

  const startIso = input.startIso && !Number.isNaN(Date.parse(input.startIso))
    ? new Date(input.startIso).toISOString()
    : startOfDay.toISOString()
  const endIso = input.endIso && !Number.isNaN(Date.parse(input.endIso))
    ? new Date(input.endIso).toISOString()
    : now.toISOString()

  const preferredChannel = (input.channelSlug || 'photos').trim().toLowerCase()
  let channelUsed = preferredChannel
  let photos = await queryChannelPhotos(payload, input.tenantId, preferredChannel, startIso, endIso, maxPhotos)

  // Graceful fallback to #media if #photos has 0 items in the requested window
  if (photos.length === 0 && preferredChannel === 'photos') {
    const fallback = await queryChannelPhotos(payload, input.tenantId, 'media', startIso, endIso, maxPhotos)
    if (fallback.length > 0) {
      photos = fallback
      channelUsed = 'media'
    }
  }

  if (photos.length === 0) {
    return {
      ok: false,
      mode: input.existingPostId ? 'appended_to_post' : 'created_draft',
      postId: '',
      slug: '',
      title: '',
      photoCount: 0,
      channelUsed,
      editUrl: '',
      error: `No non-receipt photos found in #${preferredChannel} between ${startIso} and ${endIso}.`,
    }
  }

  const narrative = await draftNarrativeWithGemini(photos, input.topic, input.title)

  // Build native Payload blocks (h2 + paragraphs in Content block, followed by native MediaBlock gallery)
  const introNodes = [
    createHeadingNode(narrative.title, 'h2'),
    ...narrative.intro.map((p) => createParagraphNode(p)),
  ]
  const galleryBlocks: any[] = [
    {
      blockType: 'content',
      columns: [
        {
          size: 'full',
          richText: createLexicalContent(introNodes),
        },
      ],
    },
    ...photos.map((ph) => ({
      blockType: 'mediaBlock',
      media: Number(ph.mediaId),
    })),
  ]

  // Mode A: Append gallery blocks to an existing Post
  if (input.existingPostId) {
    const existing = (await payload.findByID({
      collection: 'posts',
      id: input.existingPostId as number | string,
      depth: 0,
      overrideAccess: true,
    })) as any
    if (!existing) {
      throw new Error(`Post ${input.existingPostId} not found.`)
    }
    const existingLayout = Array.isArray(existing.layout) ? existing.layout : []
    const updated = (await payload.update({
      collection: 'posts',
      id: existing.id,
      data: {
        layout: [...existingLayout, ...galleryBlocks],
      } as never,
      overrideAccess: true,
    })) as any

    return {
      ok: true,
      mode: 'appended_to_post',
      postId: updated.id,
      slug: String(updated.slug || ''),
      title: String(updated.title || narrative.title),
      photoCount: photos.length,
      channelUsed,
      editUrl: `/admin/collections/posts/${updated.id}`,
    }
  }

  // Mode B: Create a brand-new DRAFT Post (human-in-the-loop before publishing)
  const created = (await payload.create({
    collection: 'posts',
    data: {
      title: narrative.title,
      slug: slugifyTitle(narrative.title),
      tenant: Number(input.tenantId),
      _status: 'draft',
      access: 'public',
      heroImage: Number(photos[0].mediaId),
      meta: {
        title: narrative.title,
        description: narrative.intro[0]?.slice(0, 155) || '',
        image: Number(photos[0].mediaId),
      },
      layout: galleryBlocks,
    } as never,
    draft: true,
    overrideAccess: true,
  })) as any

  return {
    ok: true,
    mode: 'created_draft',
    postId: created.id,
    slug: String(created.slug || ''),
    title: narrative.title,
    photoCount: photos.length,
    channelUsed,
    editUrl: `/admin/collections/posts/${created.id}`,
  }
}
