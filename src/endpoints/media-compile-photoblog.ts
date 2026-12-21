import { lookupHome, syncDestination } from '../services/myNimue'
import { verifyTarget } from '../services/portalDirectory'
/**
 * POST /api/media-ops/compile-photoblog
 *
 * Compiles non-receipt photos from `#photos` (or `#media`) within a time range
 * into a new Draft Post or appends a photo gallery section to an existing Post.
 */
import type { PayloadHandler } from 'payload'
import { canManagePortal } from '@/utilities/canManagePortal'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { compilePhotoblog } from '@/utilities/photoblogCompiler'
import { checkPhotoblogCapability } from '@/utilities/mediaQuotas'

export const mediaCompilePhotoblogHandler: PayloadHandler = async (req) => {
  const { payload, headers } = req
  const { user } = await payload.auth({ headers })
  if (!user) return Response.json({ ok: false, error: 'Not authenticated' }, { status: 401 })

  let body: Record<string, unknown> = {}
  try {
    body = (req.data as Record<string, unknown>) ?? ((await (req as unknown as Request).json()) as Record<string, unknown>)
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  const { tenantId: headerTenantId } = await resolveTenantFromHeaders().catch(() => ({ tenantId: 1 }))
  if (body.cameraSync === true && !(await verifyTarget(payload, Number(user.id), Number(body.tenantId))))
    return Response.json({ error: 'Select your own portal.' }, { status: 403 })

  const rawTenantId = body.tenantId ?? headerTenantId ?? 1
  const tenantId: number | string =
    typeof rawTenantId === 'number' || typeof rawTenantId === 'string' ? rawTenantId : 1

  const allowed = await canManagePortal(payload, user, tenantId)
  if (!allowed) {
    return Response.json({ ok: false, error: 'Portal manager permission required.' }, { status: 403 })
  }

  const cap = await checkPhotoblogCapability(payload, { tenantId, user })
  if (!cap.allowed) {
    return Response.json(
      {
        ok: false,
        code: 'PLAN_UPGRADE_REQUIRED',
        requiredPlan: 'creator',
        plan: cap.plan,
        error: cap.error || 'Upgrade to Creator ($10/mo) to unlock the AI Photoblog Compiler.',
      },
      { status: 402 },
    )
  }

  try {
    const syncSpace = body.cameraSync !== true ? undefined : body.syncSpaceId == null
      ? await lookupHome(payload,Number(tenantId),Number(user.id))
      : await syncDestination(payload,Number(tenantId),Number(user.id),Number(body.syncSpaceId))
    if (body.cameraSync === true && body.syncSpaceId != null && !syncSpace)
      return Response.json({error:'Review My Nimue before drafting.'},{status:409})
    const result = await compilePhotoblog(payload, {
      syncSpace:syncSpace ?? undefined,
      tenantId,
      userId: user.id,
      channelSlug: typeof body.channelSlug === 'string' ? body.channelSlug : 'photos',
      startIso: typeof body.startIso === 'string' ? body.startIso : undefined,
      endIso: typeof body.endIso === 'string' ? body.endIso : undefined,
      topic: typeof body.topic === 'string' ? body.topic : undefined,
      title: typeof body.title === 'string' ? body.title : undefined,
      existingPostId:
        typeof body.existingPostId === 'number' || typeof body.existingPostId === 'string'
          ? body.existingPostId
          : undefined,
      maxPhotos: typeof body.maxPhotos === 'number' ? body.maxPhotos : 20,
    })
    return Response.json(result, { status: result.ok ? 200 : 404 })
  } catch (err) {
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : 'Compile failed' },
      { status: 500 },
    )
  }
}
