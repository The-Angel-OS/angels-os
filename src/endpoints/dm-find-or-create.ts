import type { PayloadHandler } from 'payload'
import { findOrCreateDM } from '@/utilities/dmChannels'
import { ensureDMSpace } from '@/utilities/ensureSystemSpace'
import { applyRateLimit } from '@/utilities/apiRateLimiter'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'

/**
 * POST /api/dm/find-or-create
 *
 * Find or create a DM channel between the authenticated user and a target.
 *
 * Body:
 *   - targetUserId: string | 'leo'   — The other user (or 'leo' for LEO assistant)
 *   - tenantId: string               — Tenant context
 *
 * Response:
 *   - channel: { id, slug, name }
 *   - isNew: boolean
 */
export const dmFindOrCreateHandler: PayloadHandler = async (req) => {
  const { payload, headers } = req

  // Authenticate
  const { user } = await payload.auth({ headers })
  if (!user) {
    return Response.json({ message: 'Not authenticated' }, { status: 401 })
  }

  const rateLimited = applyRateLimit(req, 'default')
  if (rateLimited) return rateLimited

  // Parse body
  let body: Record<string, unknown>
  try {
    body = (await (req as unknown as Request).json()) as Record<string, unknown>
  } catch {
    return Response.json({ message: 'Invalid JSON body' }, { status: 400 })
  }

  const { targetUserId, tenantId: bodyTenantId } = body
  let tenantId = bodyTenantId ? String(bodyTenantId) : ''
  const human=targetUserId!=='leo' && targetUserId!=='nimue'
  if(human){
    const {portalActor}=await import('@/services/leoBoundary')
    const {peerAllowed}=await import('@/services/people')
    const actor=user.collection==='users'?await portalActor(payload,headers.get('host'),Number(user.id)).catch(()=>null):null
    if(!actor||(tenantId&&Number(tenantId)!==actor.tenantId)||(body.expectedOwner!=null&&Number(body.expectedOwner)!==Number(user.id))||!await peerAllowed(payload,actor.tenantId,Number(user.id),targetUserId).catch(()=>false))
      return Response.json({message:'Choose a current member of this portal.'},{status:403})
    tenantId=String(actor.tenantId)
  }
  if(targetUserId==='leo'){
    const {portalActor}=await import('@/services/leoBoundary')
    const actor=user.collection==='users'?await portalActor(payload,headers.get('host'),Number(user.id)).catch(()=>null):null
    if(!actor || (tenantId && Number(tenantId)!==actor.tenantId))return Response.json({message:'Open Leo on the intended portal.'},{status:403})
    tenantId=String(actor.tenantId)
  }
  if (!tenantId) {
    try {
      const resolved = await resolveTenantFromHeaders()
      if (resolved.tenantId != null) tenantId = String(resolved.tenantId)
    } catch {
      /* handled below */
    }
  }

  if (!targetUserId || !tenantId) {
    return Response.json(
      { message: 'Missing required fields: targetUserId, tenantId' },
      { status: 400 },
    )
  }

  try {
    // Ensure DMs space exists
    const dmSpaceId = await ensureDMSpace(tenantId as string)
    if (!dmSpaceId) {
      return Response.json(
        { message: 'Failed to provision DMs space' },
        { status: 500 },
      )
    }

    // Find or create the DM channel
    const result = await findOrCreateDM(
      tenantId as string,
      dmSpaceId,
      user.id,
      targetUserId as string | 'leo',
    )

    // Fetch the full channel for response
    const channel = await payload.findByID({
      collection: 'channels',
      id: result.channelId,
      depth: 1,
      overrideAccess: true,
    })

    // Report the channel's ACTUAL home space — new DMs are born on the AI Bus
    // (ensureDMSpace now resolves it), but a pre-fold DM may still live in the
    // legacy Direct Messages space until provision-ops/fold-dms re-homes it.
    // Clients load history against this id, so it must match the channel row.
    const chSpace = (channel as any).space
    const actualSpaceId = chSpace != null && typeof chSpace === 'object' ? chSpace.id : chSpace

    if(human){
      const {pairChannel}=await import('@/services/people')
      if(await pairChannel(payload,headers.get('host'),Number(user.id),actualSpaceId,String(channel.slug))!==Number(channel.id))
        return Response.json({message:'Could not verify both participants.'},{status:403})
    }
    if(targetUserId==='leo'){
      const {ownsLeoDM}=await import('@/services/merchantReview')
      if(!await ownsLeoDM(payload,{tenantId:Number(tenantId),userId:Number(user.id),spaceId:Number(actualSpaceId),channelSlug:String(channel.slug)}))return Response.json({message:'Private channel unavailable.'},{status:403})
    }
    return Response.json({
      channel: {
        id: String(channel.id),
        slug: (channel as any).slug,
        name: (channel as any).name,
        type: (channel as any).type,
        members: human?(channel.members||[]).map(m=>typeof m==='object'?{id:m.id,name:m.name}:m):(channel as any).members,
        source: (channel as any).source,
      },
      dmSpaceId: actualSpaceId != null ? String(actualSpaceId) : dmSpaceId,
      isNew: result.isNew,
    })
  } catch (err) {
    console.error('[dm-find-or-create] Error:', err)
    return Response.json(
      { message: err instanceof Error ? err.message : 'Internal error' },
      { status: 500 },
    )
  }
}
