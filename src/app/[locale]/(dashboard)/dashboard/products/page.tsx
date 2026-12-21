import { getTenantAiBudgetStatusCached } from '@/utilities/aiBudget'
import { SignStudio } from '@/components/fulfillment/SignStudio'
import { setRequestLocale } from 'next-intl/server'
import { getPayload } from 'payload'
import type { Where } from 'payload'
import configPromise from '@payload-config'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { ProductManager } from './ProductManager'
import { requirePortalManager } from '@/utilities/requirePortalManager'
import { resolvePageSize } from '@/utilities/pageSize'
import { WorkspaceSubNav } from '../_components/WorkspaceSubNav'
import { PODFulfillmentPanel } from '@/components/fulfillment/PODFulfillmentPanel'

export const dynamic = 'force-dynamic'

export default async function DashboardProductsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ q?: string; status?: string; page?: string; limit?: string }>
}) {
  const { locale } = await params
  const { q = '', status = 'all', page: pageParam, limit: limitParam } = await searchParams
  setRequestLocale(locale)
  await requirePortalManager()

  const payload = await getPayload({ config: configPromise })
  const { tenant, tenantId, tenantFilter } = await resolveTenantFromHeaders()
  const budget = tenantId ? await getTenantAiBudgetStatusCached(payload,tenantId).catch(()=>null) : null
  const missing = tenantId ? await payload.find({collection:'posts',depth:0,limit:6,select:{title:true},
    where:{and:[{tenant:{equals:tenantId}},{_status:{equals:'published'}},{'meta.image':{exists:false}}]}}).catch(()=>null) : null
  const pageSize = resolvePageSize(limitParam)
  const page = Math.max(1, Number(pageParam) || 1)

  // Server-side filter + pagination — spans the whole tenant catalog (was: load
  // 100 and filter in the browser, which silently capped past 100 products).
  const and: Where[] = [tenantFilter as Where]
  if (status === 'published' || status === 'draft') and.push({ _status: { equals: status } })
  if (q.trim()) and.push({ title: { like: q.trim() } })

  const products = await payload.find({
    collection: 'products',
    where: { and },
    limit: pageSize,
    page,
    depth: 1,
    sort: '-createdAt',
    overrideAccess: true,
  })

  // Serialize for client component
  const serializedProducts = products.docs.map((p: any) => ({
    id: p.id,
    title: p.title || 'Untitled',
    slug: p.slug || '',
    priceInUSD: p.priceInUSD ?? null,
    inventory: p.configuratorOptions?.pod?.provider === 'printify' ? null : p.inventory ?? null,
    supplierAvailability: p.configuratorOptions?.pod?.provider === 'printify'
      ? (p.configuratorOptions.pod.variants?.[0]?.inStock === true ? 'Available at import' : 'Check supplier') : undefined,
    status: p._status || 'draft',
    categories: Array.isArray(p.categories)
      ? p.categories.map((c: any) =>
          typeof c === 'object' ? c.title || 'Unknown' : 'Unknown',
        )
      : [],
    galleryCount: Array.isArray(p.gallery) ? p.gallery.length : 0,
    firstImageUrl:
      Array.isArray(p.gallery) && p.gallery.length > 0
        ? typeof p.gallery[0]?.image === 'object'
          ? p.gallery[0].image?.url || null
          : null
        : null,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  }))

  const prefix = locale === 'en' ? '' : `/${locale}`

  return (
    <div>
      <WorkspaceSubNav
        tabs={[
          { label: 'Products', href: `${prefix}/dashboard/products`, active: true },
          { label: 'Orders', href: `${prefix}/dashboard/orders` },
        ]}
      />
      {tenantId != null && (
        <details open className="mb-6 rounded-lg border border-border bg-card/60 px-4 py-3">
          <summary className="cursor-pointer select-none text-sm font-medium text-foreground">
            Start selling · Hosted shop or supplier catalog
          </summary>
          <div className="mt-3">
            <PODFulfillmentPanel key={String(tenantId)}
              compact
              tenantId={tenantId}
              tenantName={
                ((tenant as { branding?: { siteName?: string }; name?: string } | null)?.branding
                  ?.siteName ||
                  (tenant as { name?: string } | null)?.name ||
                  'your storefront')
              }
            />
          </div>
        </details>
      )}
      <SignStudio />
      <details className="mb-6 rounded-lg border p-4">
        <summary className="cursor-pointer">Creator desk · {missing?.totalDocs ?? 'Unknown'} posts without a cover</summary>
        {budget && <p className="my-3 text-sm">Estimated AI spend this month ${(budget.spentCents/100).toFixed(2)} of ${(budget.limitCents/100).toFixed(2)}. {budget.limitCents>0&&budget.usedRatio>=0.8?'Economy routing active.':'Standard routing.'} This is a planning threshold.</p>}
        <p>Review an existing image in <a className="underline" href="/admin/collections/media">Media</a> before generating another. Open a post to save a cover as a draft.</p>
        {missing?.docs.map(p=><a key={p.id} className="block underline py-1" href={'/admin/collections/posts/'+p.id}>{p.title}</a>)}
      </details>
      <ProductManager
        products={serializedProducts}
        totalProducts={products.totalDocs}
        page={products.page || 1}
        totalPages={products.totalPages}
        hasFilter={!!(q || status !== 'all')}
      />
    </div>
  )
}
