import portalRobots from './[locale]/(app)/robots'

// Crawlers request the root file without a locale. Reuse the same portal
// indexing policy and resolve it per request, just like the sitemap.
export const dynamic = 'force-dynamic'

export default async function robots() {
  return portalRobots()
}
