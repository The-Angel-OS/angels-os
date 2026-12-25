import { getPayload, type Where } from 'payload'
import config from '@payload-config'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { getNavOverrides } from '@/utilities/navOverrides'
import { drivePlace, places, picks, topicsFor } from '@/utilities/discovery'
import { CrewFollow } from './CrewFollow'
import { DiscoveryCards } from './DiscoveryCards'

export async function ClearwaterToday({
  exclude,
  archive = 0,
  area,
  related = '',
}: {
  exclude?: string
  archive?: number
  area?: unknown
  related?: string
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
  const place = crew ? drivePlace(area, related) : undefined
  const terms = place ? [place] : topicsFor(setting?.topics || (crew ? 'Reddick, Ocala' : ''))
  const since = new Date()
  const query = (filters: Where[]) =>
    payload
      .find({
        collection: 'posts',
        depth: 1,
        limit: 24,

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
  const [recent, targeted] = await Promise.all([
    query([]),
    terms.length ? query([{ or: terms.map((term) => ({ title: { like: term } })) }]) : null,
  ])
  if (!recent?.docs.length) return null
  const hidden = recent.docs.slice(0, archive).map((p) => p.id)
  const matches = place
    ? targeted?.docs.filter(
        (p) =>
          p.slug !== exclude &&
          !hidden.includes(p.id) &&
          p.title.toLowerCase().includes(place.toLowerCase()),
      )
    : null
  const heading = matches?.length
    ? 'More drives · ' + place
    : setting?.heading || (crew ? 'Cruisin’ Today' : 'Daily picks')
  const cards = picks(
    matches?.length ? matches : [...(targeted?.docs || []), ...recent.docs],
    terms,
    Math.floor(since.getTime() / 86400000),
    recent.docs.slice(0, archive).map((p) => p.id),
    exclude,
  )
  if (!cards.length) return null
  return (
    <section id="daily-stories" className="container my-8 scroll-mt-24" aria-label={heading}>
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
        {crew && (
          <nav aria-label="Explore drives by area" className="mb-5 flex flex-wrap gap-2">
            {['All', ...places].map((p) => (
              <a
                key={p}
                href={
                  p === 'All'
                    ? '/#daily-stories'
                    : '/?driveArea=' + encodeURIComponent(p) + '#daily-stories'
                }
                aria-current={(place || 'All') === p ? 'page' : undefined}
                className="rounded-full border border-slate-500 px-3 py-2 text-sm aria-[current=page]:bg-amber-300 aria-[current=page]:text-black"
              >
                {p}
              </a>
            ))}
          </nav>
        )}
        {place && !matches?.length && (
          <p className="mb-4">No additional drives for {place} here. Try these daily picks.</p>
        )}
        <DiscoveryCards
          tenant={Number(tenantId)}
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
