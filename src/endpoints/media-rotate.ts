/**
 * Permanent Image Rotation in Cloudflare R2 — POST /api/media-ops/rotate
 *
 * Rotates an image in-place (90 / 180 / 270 degrees clockwise) using `sharp`,
 * overwrites the exact R2 object key so every existing channel message and
 * gallery reference updates automatically, updates `width`/`height`/`filesize`
 * on the `media` document, and returns a cache-busted URL.
 *
 * Strictly gated to tenant_admin / tenant_manager / super_admin for the media's
 * tenant. Zero database migrations.
 */
import type { PayloadHandler } from 'payload'
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { ADMIN_ROLES, checkRole } from '@/access/utilities'
import { getR2Client, r2Bucket, r2PublicUrl } from '@/utilities/r2Client'
import { usingR2 } from '@/utilities/mediaStorage'
import { applyRateLimit } from '@/utilities/apiRateLimiter'
import { logError } from '@/utilities/logError'

const MANAGER_ROLES = new Set(['tenant_admin', 'tenant_manager'])

async function canManageMediaTenant(
  req: Parameters<PayloadHandler>[0],
  tenantId: number | string | null | undefined,
): Promise<boolean> {
  if (!req.user) return false
  if (checkRole(ADMIN_ROLES, req.user)) return true
  if (tenantId == null) return false
  const memberships = await req.payload.find({
    collection: 'tenant-memberships',
    where: {
      and: [
        { user: { equals: req.user.id } },
        { tenant: { equals: tenantId } },
        { status: { equals: 'active' } },
      ],
    },
    limit: 5,
    depth: 0,
    overrideAccess: true,
  })
  return memberships.docs.some((m) => MANAGER_ROLES.has(String((m as { role?: string }).role)))
}

async function streamToBuffer(body: unknown): Promise<Buffer> {
  if (!body) return Buffer.alloc(0)
  if (Buffer.isBuffer(body)) return body
  if (body instanceof Uint8Array) return Buffer.from(body)
  // AWS SDK v3 SdkStreamMixin has transformToByteArray()
  const maybeSdk = body as { transformToByteArray?: () => Promise<Uint8Array> }
  if (typeof maybeSdk.transformToByteArray === 'function') {
    return Buffer.from(await maybeSdk.transformToByteArray())
  }
  const chunks: Uint8Array[] = []
  for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
    chunks.push(typeof chunk === 'string' ? Uint8Array.from(Buffer.from(chunk)) : new Uint8Array(chunk))
  }
  return Buffer.concat(chunks)
}

export const mediaRotateHandler: PayloadHandler = async (req) => {
  const { payload, headers } = req
  if ((req.method || (req as unknown as Request).method)?.toUpperCase() !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 })
  }

  const { user } = await payload.auth({ headers })
  if (!user) return Response.json({ error: 'Authentication required' }, { status: 401 })
  // Ensure req.user is populated for helper checks
  const authedReq = Object.assign(Object.create(Object.getPrototypeOf(req)), req, { user })

  const rateLimited = applyRateLimit(req, 'default')
  if (rateLimited) return rateLimited

  let body: Record<string, unknown> = {}
  try {
    body = (await (req as unknown as Request).json()) as Record<string, unknown>
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const mediaId = body.mediaId as number | string | undefined
  if (!mediaId) {
    return Response.json({ error: 'mediaId is required' }, { status: 400 })
  }

  const rawDeg = Number(body.degrees ?? 90)
  const normalizedDeg = ((Math.round(rawDeg / 90) * 90) % 360 + 360) % 360
  if (normalizedDeg !== 90 && normalizedDeg !== 180 && normalizedDeg !== 270) {
    return Response.json({ error: 'degrees must be 90, 180, 270, or -90' }, { status: 400 })
  }

  try {
    const mediaDoc = (await payload
      .findByID({
        collection: 'media',
        id: mediaId,
        depth: 0,
        overrideAccess: true,
      })
      .catch(() => null)) as Record<string, unknown> | null

    if (!mediaDoc) {
      return Response.json({ error: 'Media item not found' }, { status: 404 })
    }

    const mimeType = String(mediaDoc.mimeType || '')
    if (!mimeType.startsWith('image/')) {
      return Response.json({ error: 'Only image media can be rotated' }, { status: 400 })
    }

    const rawTenant = mediaDoc.tenant
    const tenantId =
      rawTenant && typeof rawTenant === 'object'
        ? (rawTenant as { id?: number | string }).id
        : (rawTenant as number | string | undefined)

    if (!(await canManageMediaTenant(authedReq, tenantId))) {
      return Response.json({ error: 'Not permitted to modify this portal’s media' }, { status: 403 })
    }

    const filename = String(mediaDoc.filename || '').trim()
    if (!filename) {
      return Response.json({ error: 'Media item has no filename/key' }, { status: 400 })
    }

    const r2 = usingR2 ? getR2Client() : null
    if (!r2 || !r2Bucket()) {
      return Response.json({ error: 'R2 storage is not configured on this node' }, { status: 503 })
    }

    // 1. Download original bytes from R2 (fallback to public URL if needed)
    let origBuf: Buffer | null = null
    try {
      const obj = await r2.send(new GetObjectCommand({ Bucket: r2Bucket(), Key: filename }))
      origBuf = await streamToBuffer(obj.Body)
    } catch {
      const publicUrl = String(mediaDoc.url || r2PublicUrl(filename))
      if (publicUrl.startsWith('http')) {
        const res = await fetch(publicUrl, { signal: AbortSignal.timeout(15_000) })
        if (res.ok) origBuf = Buffer.from(await res.arrayBuffer())
      }
    }

    if (!origBuf || origBuf.length === 0) {
      return Response.json({ error: 'Could not download source image from R2' }, { status: 502 })
    }

    // 2. Rotate via sharp (baking EXIF orientation first, then applying requested angle)
    const { default: sharp } = await import('sharp')
    const rotated = await sharp(origBuf)
      .rotate() // respect any existing EXIF orientation first
      .rotate(normalizedDeg)
      .toBuffer({ resolveWithObject: true })

    // 3. Overwrite exact same R2 key so every channel message & gallery ref updates automatically
    await r2.send(
      new PutObjectCommand({
        Bucket: r2Bucket(),
        Key: filename,
        Body: rotated.data,
        ContentType: mimeType || 'image/jpeg',
        CacheControl: 'public, max-age=60, must-revalidate',
      }),
    )

    // 4. Update dimensions & filesize in Payload Media doc
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (payload.update as any)({
      collection: 'media',
      id: mediaId,
      data: {
        width: rotated.info.width,
        height: rotated.info.height,
        filesize: rotated.info.size,
      },
      overrideAccess: true,
    })

    const version = Date.now()
    const baseUrl = String(mediaDoc.url || r2PublicUrl(filename)).split('?')[0]
    return Response.json({
      ok: true,
      mediaId,
      degrees: normalizedDeg,
      width: rotated.info.width,
      height: rotated.info.height,
      filesize: rotated.info.size,
      version,
      url: `${baseUrl}?v=${version}`,
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Image rotation failed'
    void logError({
      source: 'media-ops/rotate',
      message: `Rotate failed for media ${mediaId}: ${msg}`,
      details: err instanceof Error ? err.stack : String(err),
      statusCode: 500,
    })
    return Response.json({ error: msg }, { status: 500 })
  }
}
