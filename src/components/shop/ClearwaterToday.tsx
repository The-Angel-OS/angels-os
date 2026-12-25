import { getPayload, type Where } from 'payload'
import config from '@payload-config'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { getNavOverrides } from '@/utilities/navOverrides'
import { picks, topicsFor } from '@/utilities/discovery'
import { CrewFollow } from './CrewFollow'
import { DiscoveryCards } from './DiscoveryCards'

export async function ClearwaterToday({
  exclude,
  archive = 0,
}: {
  exclude?: string
  archive?: number
}) {
  const { tenant, tenantId } = await resolveTenantFromHeaders()
  if (!tenantId || !tenant?.slug) return null
  const crew =
    tenant.domain === 'clearwater-cruisin.spacesangels.com' && tenant.slug === 'clearwater-cruisin'
  const payload = await getPayload({ config })
  const setting = await getNavOverrides(payload, tenantId)
    .then((n) => n.discovery)
    .catch(() => ({ enabled: false, topics: '', heading: '' }))
  if (!(setting?.enabled ?? crew)) return null
  const terms = topicsFor(setting?.topics || (crew ? 'Reddick, Ocala' : ''))
  const since = new Date()
  const query = (filters: Where[]) =>
    payload
      .find({
        collection: 'posts',
        depth: 1,
        limit: 30,
        sort: '-publishedOn',
        select: { title: true, slug: true, meta: true, publishedOn: true },
        req: { headers: new Headers({ 'x-tenant-id': tenant.slug }) },
        overrideAccess: false,
        where: {
          and: [
            { tenant: { equals: tenantId } },
            { access: { equals: 'public' } },
            { _status: { equals: 'published' } },
            { publishedOn: { less_than_equal: since.toISOString() } },
            ...filters,
          ],
        },
      })
      .catch(() => null)
  const recent = await query([])
  if (!recent?.docs.length) return null
  const targeted = terms.length
    ? await query([{ or: terms.map((term) => ({ title: { like: term } })) }])
    : null
  const heading = setting?.heading || (crew ? 'Cruisin’ Today' : 'Daily picks')
  const cards = picks(
    [...(targeted?.docs || []), ...recent.docs],
    terms,
    Math.floor(since.getTime() / 86400000),
    recent.docs.slice(0, archive).map((p) => p.id),
    exclude,
  )
  if (!cards.length) return null
  return (
    <section className="container my-8" aria-label={heading}>
      <div className="rounded-3xl bg-slate-950 text-white p-5 sm:p-7">
        <div className="flex flex-wrap justify-between items-center gap-4 mb-5">
          <div>
            <p className="uppercase text-xs tracking-widest text-amber-300">
              {crew ? 'Based in Reddick · Around Ocala and along I-75' : 'From the archive'}
            </p>
            <h2 className="text-3xl font-semibold mt-2">{heading}</h2>
            {crew && (
              <p className="text-sm mt-2">
                Most days we’re around Ocala. Once or twice a month we head back to Clearwater.
              </p>
            )}
          </div>
          {crew && <CrewFollow newest={String(recent.docs[0].id)} />}
        </div>
        <DiscoveryCards
          key={tenant.slug}
          portal={tenant.slug}
          cards={cards.map((p) => {
            const image = p.meta?.image
            return {
              id: p.id,
              title: p.title.replace(/^\d{6}\s+(?:\d{4}\s+){0,2}/, ''),
              slug: p.slug!,
              date: String(p.publishedOn).slice(0, 10),
              image: typeof image === 'object' && image ? image.url || '' : '',
            }
          })}
        />
        <nav
          className="flex flex-wrap gap-5 mt-5 text-sm underline underline-offset-4"
          aria-label="Explore stories"
        >
          {crew ? (
            <>
              <a href="/videos">More drives</a>
              <a href="/shop">See both shirt designs</a>
              <a href="/community">Community</a>
            </>
          ) : (
            <a href="/posts">All posts</a>
          )}
        </nav>
      </div>
    </section>
  )
}
