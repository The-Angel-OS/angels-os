/**
 * Sprint J — Angel OS KDP & Coloring Book Studio Endpoints
 *
 * Zero-DB-migration routes backed by SettingService + Google Imagen (generateImage) + sharp:
 *   - GET  /api/kdp-ops/projects         — list saved KDP book projects for active tenant
 *   - POST /api/kdp-ops/plan             — LEO Book Architect drafts title, keywords, blurb & page prompts
 *   - POST /api/kdp-ops/generate-page    — generate a coloring page or front cover via generateImage
 *   - GET  /api/kdp-ops/export-pdf       — stream KDP interior PDF, full-wrap cover PDF, or metadata JSON
 *   - POST /api/kdp-ops/publish-product  — 1-click publish Digital Edition into tenant's Products storefront
 */
import type { Payload, PayloadHandler } from 'payload'
import sharp from 'sharp'
import { getSetting, setSetting } from '@/services/SettingService'
import { generateImage } from '@/utilities/imageGeneration'
import { canManagePortal } from '@/utilities/canManagePortal'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import {
  KDP_NICHE_PRESETS,
  assembleKdpCoverPdf,
  assembleKdpInteriorPdf,
  buildColoringPagePrompt,
  buildCoverArtPrompt,
  calculateKdpCoverDimensions,
  type KdpBookProject,
  type KdpPageSpec,
  type PdfJpegImage,
} from '@/lib/kdp/kdpStudio'

const SETTING_CATEGORY = 'kdp_studio'
const PROJECTS_KEY = 'projects_v1'

async function resolveManagerContext(req: Parameters<PayloadHandler>[0]): Promise<{
  ok: true
  tenantId: number | string
  siteName: string
} | { ok: false; status: number; error: string }> {
  if (!req.user) {
    return { ok: false, status: 401, error: 'Authentication required' }
  }
  const { tenant } = await resolveTenantFromHeaders()
  const tenantId = tenant?.id ?? 1
  const allowed = await canManagePortal(req.payload, req.user, tenantId)
  if (!allowed) {
    return { ok: false, status: 403, error: 'Portal manager standing required' }
  }
  return {
    ok: true,
    tenantId,
    siteName: tenant?.branding?.siteName || tenant?.name || 'Angel OS Creator',
  }
}

async function loadProjects(payload: Payload, tenantId: number | string): Promise<KdpBookProject[]> {
  const scope = { entityName: SETTING_CATEGORY, entityId: String(tenantId), tenantId }
  const raw = await getSetting(payload, scope, PROJECTS_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as KdpBookProject[]) : []
  } catch {
    return []
  }
}

async function saveProjects(
  payload: Payload,
  tenantId: number | string,
  projects: KdpBookProject[],
): Promise<void> {
  const scope = { entityName: SETTING_CATEGORY, entityId: String(tenantId), tenantId }
  await setSetting(payload, scope, PROJECTS_KEY, JSON.stringify(projects.slice(0, 25)))
}

async function fetchJpegForPdf(url: string): Promise<PdfJpegImage | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const input = Buffer.from(await res.arrayBuffer())
    const { data, info } = await sharp(input)
      .flatten({ background: '#ffffff' })
      .resize({ width: 1600, height: 2100, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 88, chromaSubsampling: '4:4:4' })
      .toBuffer({ resolveWithObject: true })
    return { data, width: info.width, height: info.height }
  } catch {
    return null
  }
}

async function draftBookWithGemini(opts: {
  theme: string
  targetAudience: string
  styleGuide: string
  designCount: number
  authorName: string
  sampleSubjects: string[]
}): Promise<{
  title: string
  subtitle: string
  blurb: string
  keywords: string[]
  categories: string[]
  pages: KdpPageSpec[]
}> {
  const apiKey = process.env.GOOGLE_AI_API_KEY
  const model = process.env.GOOGLE_MODEL || 'gemini-2.5-flash'

  if (apiKey) {
    try {
      const prompt = [
        `You are LEO, an Amazon KDP Bestseller Book Architect.`,
        `Design a cohesive coloring book plan for theme "${opts.theme}" aimed at "${opts.targetAudience}".`,
        `Generate EXACTLY ${opts.designCount} unique, vivid, concrete illustration subjects (no duplicates).`,
        `Return ONLY valid JSON with this exact shape:`,
        `{"title":"...","subtitle":"...","blurb":"...","keywords":["7 amazon backend keywords"],"categories":["2 BISAC categories"],"pages":[{"title":"short page title","subject":"detailed visual scene description"}]}`,
      ].join('\n')

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.7 },
          }),
        },
      )

      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
        }
        const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || ''
        const parsed = JSON.parse(rawText) as {
          title?: string
          subtitle?: string
          blurb?: string
          keywords?: string[]
          categories?: string[]
          pages?: Array<{ title?: string; subject?: string }>
        }
        if (parsed.title && Array.isArray(parsed.pages) && parsed.pages.length > 0) {
          return {
            title: String(parsed.title).slice(0, 120),
            subtitle: String(parsed.subtitle || `A ${opts.theme} Coloring Book`).slice(0, 160),
            blurb: String(parsed.blurb || '').slice(0, 800),
            keywords: (parsed.keywords || []).slice(0, 7).map(String),
            categories: (parsed.categories || []).slice(0, 3).map(String),
            pages: parsed.pages.slice(0, opts.designCount).map((p, i) => ({
              index: i + 1,
              title: String(p.title || `Design #${i + 1}`),
              prompt: buildColoringPagePrompt(String(p.subject || p.title || opts.theme), opts.styleGuide),
            })),
          }
        }
      }
    } catch {
      /* fall through to deterministic plan */
    }
  }

  // Deterministic fallback when offline or Gemini unavailable
  const pages: KdpPageSpec[] = Array.from({ length: opts.designCount }, (_, i) => {
    const base = opts.sampleSubjects[i % opts.sampleSubjects.length] || `${opts.theme} scene #${i + 1}`
    const variation = i >= opts.sampleSubjects.length ? ` (variation ${Math.floor(i / opts.sampleSubjects.length) + 1})` : ''
    return {
      index: i + 1,
      title: `Page ${i + 1} — ${opts.theme.split(' ')[0]} Scene`,
      prompt: buildColoringPagePrompt(`${base}${variation}`, opts.styleGuide),
    }
  })

  return {
    title: `${opts.theme}: A Relaxing Coloring Book`,
    subtitle: `${opts.designCount} Original Single-Sided Designs for ${opts.targetAudience}`,
    blurb: `Unwind with ${opts.designCount} hand-crafted ${opts.theme.toLowerCase()} illustrations printed on single-sided 8.5" x 11" pages to prevent marker bleed-through. Perfect for colored pencils, gel pens, and alcohol markers.`,
    keywords: [
      `${opts.theme.toLowerCase()} coloring book`,
      'bold and easy coloring pages',
      'stress relief coloring book',
      'single sided coloring pages',
      'gift for coloring lovers',
      'mindful relaxation art',
      opts.targetAudience.toLowerCase(),
    ],
    categories: [
      'CRAFTS & HOBBIES / Coloring Books',
      'ART / Techniques / Pen & Ink Drawing',
    ],
    pages,
  }
}

export const kdpProjectsHandler: PayloadHandler = async (req) => {
  const ctx = await resolveManagerContext(req)
  if (!ctx.ok) return Response.json({ error: ctx.error }, { status: ctx.status })
  const projects = await loadProjects(req.payload, ctx.tenantId)
  return Response.json({ ok: true, projects, presets: KDP_NICHE_PRESETS })
}

export const kdpPlanHandler: PayloadHandler = async (req) => {
  const ctx = await resolveManagerContext(req)
  if (!ctx.ok) return Response.json({ error: ctx.error }, { status: ctx.status })

  const body = (await (req as Request).json().catch(() => ({}))) as {
    presetId?: string
    theme?: string
    targetAudience?: string
    styleGuide?: string
    authorName?: string
    designCount?: number
    includeBlankBacks?: boolean
  }

  const preset = KDP_NICHE_PRESETS.find((p) => p.id === body.presetId) || KDP_NICHE_PRESETS[0]!
  const theme = (body.theme || preset.theme).trim()
  const targetAudience = (body.targetAudience || preset.targetAudience).trim()
  const styleGuide = (body.styleGuide || preset.styleGuide).trim()
  const authorName = (body.authorName || ctx.siteName).trim()
  const designCount = Math.max(4, Math.min(40, Number(body.designCount) || 12))
  const includeBlankBacks = body.includeBlankBacks !== false

  const drafted = await draftBookWithGemini({
    theme,
    targetAudience,
    styleGuide,
    designCount,
    authorName,
    sampleSubjects: preset.sampleSubjects,
  })

  const now = new Date().toISOString()
  const project: KdpBookProject = {
    id: `kdp_${Date.now().toString(36)}`,
    tenantId: ctx.tenantId,
    title: drafted.title,
    subtitle: drafted.subtitle,
    authorName,
    theme,
    targetAudience,
    styleGuide,
    blurb: drafted.blurb,
    keywords: drafted.keywords,
    categories: drafted.categories,
    trimWidthIn: 8.5,
    trimHeightIn: 11,
    includeBlankBacks,
    coverPrompt: buildCoverArtPrompt(drafted.title, theme, targetAudience),
    pages: drafted.pages,
    createdAt: now,
    updatedAt: now,
  }

  const existing = await loadProjects(req.payload, ctx.tenantId)
  await saveProjects(req.payload, ctx.tenantId, [project, ...existing])

  return Response.json({
    ok: true,
    project,
    dimensions: calculateKdpCoverDimensions({
      designCount: project.pages.length,
      includeBlankBacks: project.includeBlankBacks,
    }),
  })
}

export const kdpGeneratePageHandler: PayloadHandler = async (req) => {
  const ctx = await resolveManagerContext(req)
  if (!ctx.ok) return Response.json({ error: ctx.error }, { status: ctx.status })

  const body = (await (req as Request).json().catch(() => ({}))) as {
    projectId?: string
    pageIndex?: number | 'cover'
    customPrompt?: string
  }

  const projects = await loadProjects(req.payload, ctx.tenantId)
  const project = projects.find((p) => p.id === body.projectId)
  if (!project) {
    return Response.json({ error: 'KDP project not found' }, { status: 404 })
  }

  const isCover = body.pageIndex === 'cover'
  const targetPage = !isCover ? project.pages.find((p) => p.index === Number(body.pageIndex)) : null
  if (!isCover && !targetPage) {
    return Response.json({ error: 'Page index not found' }, { status: 404 })
  }

  const prompt = (body.customPrompt || (isCover ? project.coverPrompt : targetPage!.prompt)).trim()
  const gen = await generateImage(
    {
      prompt,
      autoUpload: true,
      tenantId: Number(ctx.tenantId),
      enhancementContext: {
        brandStyle: isCover
          ? 'vibrant full-color Amazon KDP paperback cover illustration, no text'
          : 'crisp black ink coloring book line art on pure white background, no shading, no text',
      },
    },
    req.payload,
  )

  if (!gen.success || !gen.mediaId) {
    return Response.json(
      { error: gen.error || 'Image generation failed — verify GOOGLE_AI_API_KEY.' },
      { status: 502 },
    )
  }

  const mediaDoc = await req.payload.findByID({
    collection: 'media',
    id: gen.mediaId,
    depth: 0,
    overrideAccess: true,
  })
  const imageUrl = String((mediaDoc as { url?: string })?.url || '')

  if (isCover) {
    project.coverMediaId = gen.mediaId
    project.coverImageUrl = imageUrl
    if (body.customPrompt) project.coverPrompt = body.customPrompt
  } else if (targetPage) {
    targetPage.mediaId = gen.mediaId
    targetPage.imageUrl = imageUrl
    if (body.customPrompt) targetPage.prompt = body.customPrompt
  }
  project.updatedAt = new Date().toISOString()

  await saveProjects(req.payload, ctx.tenantId, projects)

  return Response.json({ ok: true, project, mediaId: gen.mediaId, imageUrl })
}

export const kdpExportPdfHandler: PayloadHandler = async (req) => {
  const ctx = await resolveManagerContext(req)
  if (!ctx.ok) return Response.json({ error: ctx.error }, { status: ctx.status })

  const url = new URL(req.url || 'http://localhost', 'http://localhost')
  const projectId = url.searchParams.get('projectId') || ''
  const kind = url.searchParams.get('kind') || 'interior'

  const projects = await loadProjects(req.payload, ctx.tenantId)
  const project = projects.find((p) => p.id === projectId)
  if (!project) {
    return Response.json({ error: 'KDP project not found' }, { status: 404 })
  }

  const safeSlug = project.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'kdp-book'

  if (kind === 'metadata') {
    const dims = calculateKdpCoverDimensions({
      designCount: project.pages.length,
      includeBlankBacks: project.includeBlankBacks,
      trimWidthIn: project.trimWidthIn,
      trimHeightIn: project.trimHeightIn,
    })
    return new Response(
      JSON.stringify(
        {
          title: project.title,
          subtitle: project.subtitle,
          author: project.authorName,
          description: project.blurb,
          keywords: project.keywords,
          categories: project.categories,
          kdpSpecs: dims,
        },
        null,
        2,
      ),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Content-Disposition': `attachment; filename="${safeSlug}-kdp-metadata.json"`,
        },
      },
    )
  }

  if (kind === 'cover') {
    const coverImg = project.coverImageUrl ? await fetchJpegForPdf(project.coverImageUrl) : null
    const pdf = assembleKdpCoverPdf(project, project.pages.length, coverImg)
    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${safeSlug}-kdp-cover.pdf"`,
      },
    })
  }

  // Interior PDF
  const illustrations: Array<{ title: string; image?: PdfJpegImage | null }> = []
  for (const page of project.pages) {
    const img = page.imageUrl ? await fetchJpegForPdf(page.imageUrl) : null
    illustrations.push({ title: page.title, image: img })
  }

  const pdf = assembleKdpInteriorPdf(project, illustrations)
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${safeSlug}-kdp-interior.pdf"`,
    },
  })
}

export const kdpPublishProductHandler: PayloadHandler = async (req) => {
  const ctx = await resolveManagerContext(req)
  if (!ctx.ok) return Response.json({ error: ctx.error }, { status: ctx.status })

  const body = (await (req as Request).json().catch(() => ({}))) as {
    projectId?: string
    priceUsd?: number
  }

  const projects = await loadProjects(req.payload, ctx.tenantId)
  const project = projects.find((p) => p.id === body.projectId)
  if (!project) {
    return Response.json({ error: 'KDP project not found' }, { status: 404 })
  }

  const priceUsd = Math.max(1, Number(body.priceUsd) || 9.99)
  const slug = `${project.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50)}-printable-edition`

  const gallery = [
    ...(project.coverMediaId ? [{ image: project.coverMediaId }] : []),
    ...project.pages
      .filter((p) => p.mediaId)
      .slice(0, 3)
      .map((p) => ({ image: p.mediaId })),
  ]

  const created = await req.payload.create({
    collection: 'products',
    data: {
      title: `${project.title} (Printable PDF Edition)`,
      slug,
      tenant: ctx.tenantId as never,
      priceInUSDEnabled: true,
      priceInUSD: Math.round(priceUsd * 100),
      _status: 'published',
      ...(gallery.length > 0 ? { gallery: gallery as never } : {}),
      meta: {
        title: `${project.title} — Printable Coloring Book PDF`,
        description: project.blurb || project.subtitle,
        ...(project.coverMediaId ? { image: project.coverMediaId as never } : {}),
      },
    } as never,
    overrideAccess: true,
  })

  project.publishedProductId = created.id
  project.publishedProductSlug = String((created as { slug?: string }).slug || slug)
  project.updatedAt = new Date().toISOString()
  await saveProjects(req.payload, ctx.tenantId, projects)

  return Response.json({
    ok: true,
    productId: created.id,
    productUrl: `/products/${project.publishedProductSlug}`,
    project,
  })
}
