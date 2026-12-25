import { getPayload } from 'payload'
import config from '@payload-config'
import { merchantCards } from '@/services/merchantReview'
import { previewQuote } from '@/services/previewQuote'
import { rehearsal } from '@/services/commerceRehearsal'
import { sandboxCycle } from '@/services/sandboxCycle'

export async function POST(req: Request) {
  const host = 'clearwater-cruisin.spacesangels.com'
  const fail = (status: number) =>
    Response.json({ error: 'Rehearsal unavailable. Review the selection again.' }, { status })
  if (
    req.headers.get('host') !== host ||
    req.headers.get('origin') !== 'https://' + host ||
    req.headers.get('content-type') !== 'application/json'
  )
    return fail(403)
  try {
    const payload = await getPayload({ config })
    const { user } = await payload.auth({ headers: req.headers })
    if (user?.collection !== 'users' || !user.roles?.includes('super_admin')) return fail(403)
    const tenant = await payload.findByID({ collection: 'tenants', id: 5, depth: 0 })
    if (tenant.domain !== host || tenant.slug !== 'clearwater-cruisin') return fail(403)
    const body = await req.json()
    if (
      typeof body?.size !== 'string' ||
      typeof body.design !== 'string' ||
      !['review', 'confirm'].includes(body.action)
    )
      return fail(400)
    const data = await merchantCards(payload, 5, 1, true)
    const quote = previewQuote(
      data,
      body.design,
      body.size,
      String(user.id),
      new Date().toISOString().slice(0, 10),
    )
    if (!quote) return fail(409)
    if (body.action === 'review') {
      const checks = rehearsal()
      if (!checks.length || checks.some((c) => !c.pass)) return fail(409)
      return Response.json({ ...quote, simulation: checks.map((c) => c.label) })
    }
    if (body.key !== quote.key) return fail(409)
    const result = await sandboxCycle(quote.key, process.env, quote.total)
    return Response.json({ verified: result.providerVerified })
  } catch {
    return fail(503)
  }
}
