import type { PayloadHandler } from 'payload'
import { privateActor, allowedPortalTool } from '@/services/leoBoundary'

export function gallerySelection(value: unknown, choices: number[]) {
  if (
    !Array.isArray(value) ||
    !value.length ||
    value.length > 40 ||
    new Set(value).size !== value.length ||
    !value.every((i) => Number.isSafeInteger(i) && choices.includes(i))
  )
    return null
  return value.map((image) => ({ image }))
}

export const galleryReview: PayloadHandler = async (req) => {
  const reply = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store' } })
  const fail = (status: number) =>
    reply({ message: 'Reopen the current portal and review the selection again.' }, status)
  if (req.user?.collection !== 'users') return fail(401)
  const body = await (req as Request).json().catch(() => null)
  if (
    !body ||
    typeof body.channel !== 'string' ||
    !['view', 'preview', 'approve'].includes(body.action)
  )
    return fail(400)
  const owner = Number(req.user.id)
  const actor = await privateActor(
    req.payload,
    req.headers.get('host'),
    owner,
    Number(body.space),
    body.channel,
  ).catch(() => null)
  if (!actor || String(actor.tenantId) !== body.tenant || String(owner) !== body.owner)
    return fail(403)
  const canEdit = allowedPortalTool('add_gallery_to_page', actor.role)
  const info = { portal: actor.slug, role: actor.role, canEdit }
  if (!body.slug && body.action === 'view') return reply(info)
  if (typeof body.slug !== 'string' || !/^[\w-]{1,250}$/.test(body.slug)) return fail(400)
  const access = { user: req.user, req, overrideAccess: false, depth: 0 }
  const posts = await req.payload.find({
    ...access,
    collection: 'posts',
    limit: 2,
    where: {
      and: [
        { tenant: { equals: actor.tenantId } },
        { slug: { equals: body.slug } },
        { _status: { equals: 'published' } },
      ],
    },
  })
  if (posts.totalDocs !== 1) return fail(404)
  const post = posts.docs[0]
  const context = { ...info, id: post.id, title: post.title, revision: post.updatedAt }
  if (body.action === 'view') return reply(context)
  if (!canEdit || post.id !== body.id || post.updatedAt !== body.revision) return fail(409)
  if (
    typeof body.date !== 'string' ||
    !/^20\d\d-\d\d-\d\d$/.test(body.date) ||
    !Number.isFinite(Date.parse(body.date)) ||
    new Date(body.date).toISOString().slice(0, 10) !== body.date
  )
    return fail(400)
  const media = await req.payload.find({
    ...access,
    collection: 'media',
    limit: 40,
    sort: 'filename',
    where: {
      and: [
        { tenant: { equals: actor.tenantId } },
        { createdBy: { equals: owner } },
        { filename: { contains: body.date.replaceAll('-', '') } },
        { mimeType: { like: 'image/' } },
      ],
    },
  })
  const layout = post.layout || []
  const used = new Set(
    layout.flatMap((b) =>
      b.blockType === 'gallery'
        ? (b.images ?? []).map((i) => (typeof i.image === 'number' ? i.image : i.image?.id))
        : [],
    ),
  )
  const choices = media.docs.filter(
    (m) =>
      m.url &&
      m.mimeType?.startsWith('image/') &&
      Number(m.tenant) === actor.tenantId &&
      Number(m.createdBy) === owner &&
      !used.has(m.id),
  )
  if (body.action === 'preview')
    return reply({
      ...context,
      total: media.totalDocs,
      images: choices.map((m) => ({
        id: m.id,
        name: m.filename,
        url: m.sizes?.thumbnail?.url || m.url,
      })),
    })
  if (req.headers.get('origin') !== 'https://' + req.headers.get('host')) return fail(403)
  const images = gallerySelection(
    body.ids,
    choices.map((m) => m.id),
  )
  if (!images) return fail(409)
  const latest = await req.payload.findByID({
    ...access,
    collection: 'posts',
    id: post.id,
    draft: true,
  })
  if (latest.updatedAt !== post.updatedAt || latest._status !== 'published') return fail(409)
  const result = await req.payload.update({
    ...access,
    collection: 'posts',
    id: post.id,
    overrideLock: false,
    data: { layout: [...layout, { blockType: 'gallery', columns: '3', images }] },
  })
  return reply({ id: result.id, count: images.length })
}
