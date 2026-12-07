/**
 * GET /api/media-ops/usage
 *
 * Returns live per-portal R2 storage consumption, monthly Gemini Vision scan
 * counts, and Photoblog capability for the signed-in portal manager.
 * Powers the Usage Meter in both `/dashboard/media` and Nimue's Snap & Sync.
 */
import type { PayloadHandler } from 'payload'
import { canManagePortal } from '@/utilities/canManagePortal'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { getPortalMediaUsage } from '@/utilities/mediaQuotas'

export const mediaUsageHandler: PayloadHandler = async (req) => {
  const { payload, headers } = req
  const { user } = await payload.auth({ headers })
  if (!user) return Response.json({ ok: false, error: 'Not authenticated' }, { status: 401 })

  const url = new URL(req.url || 'http://localhost', 'http://localhost')
  const { tenantId: headerTenantId } = await resolveTenantFromHeaders().catch(() => ({ tenantId: 1 }))
  const tenantIdParam = url.searchParams.get('tenantId')
  const tenantId: number | string = tenantIdParam || headerTenantId || 1

  const allowed = await canManagePortal(payload, user, tenantId)
  if (!allowed) {
    return Response.json({ ok: false, error: 'Portal manager permission required.' }, { status: 403 })
  }

  const usage = await getPortalMediaUsage(payload, { tenantId, user })
  return Response.json({ ok: true, tenantId, ...usage })
}
