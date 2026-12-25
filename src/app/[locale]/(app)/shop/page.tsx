import { CruisinPreview, showCruisinPreview } from '@/components/shop/CruisinPreview'
import {shopCategoryId} from '@/services/shopCategories'
import { SignStudio } from '@/components/fulfillment/SignStudio'
import {storefront} from '@/lib/fulfillment/catalog'
import {getTenantPODSettings} from '@/lib/fulfillment/config'
import { Grid } from '@/components/Grid'
import { ProductGridItem } from '@/components/ProductGridItem'
import configPromise from '@payload-config'
import { getPayload } from 'payload'
import type { Metadata } from 'next'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import React from 'react'
import Link from 'next/link'
import { FeaturedProductsHero } from '@/components/shop/FeaturedProductsHero'

export async function generateMetadata(): Promise<Metadata> {
  const { tenant } = await resolveTenantFromHeaders()
  const siteName = tenant?.branding?.siteName || tenant?.name || 'Angel OS'
  return {
    title: 'Shop', // bare — the (app) layout's title.template appends the portal name
    description: `Products crafted with care from ${siteName}.`,
  }
}

type SearchParams = { [key: string]: string | string[] | undefined }

type Props = {
  searchParams: Promise<SearchParams>
}

/**
 * Shop page — tenant-aware product listing.
 *
 * Reads x-tenant-id from middleware to resolve the current tenant,
 * then filters products to only show items belonging to that tenant.
 * Uses overrideAccess: true with explicit tenant filter to bypass
 * the multi-tenant plugin's access control (which was hiding products
 * when the hostname-derived slug didn't match tenant records).
 */
const PRODUCTS_PER_PAGE = 12

export default async function ShopPage({ searchParams }: Props) {
  const { q: searchValue, sort, category, page: pageParam } = await searchParams
  const payload = await getPayload({ config: configPromise })
  const { tenantFilter,tenantId,tenant } = await resolveTenantFromHeaders()
  const hosted=tenantId?storefront((await getTenantPODSettings(payload,tenantId)).storefrontUrl):null

  const pageRaw = Array.isArray(pageParam) ? pageParam[0] : pageParam
  const page = Math.max(1, Number.parseInt(pageRaw || '1', 10) || 1)

  const categoryId=shopCategoryId(category)
  const preview = showCruisinPreview(tenant?.domain,tenant?.slug,page,Boolean(searchValue||categoryId))
  const stories=preview && tenantId ? await payload.find({
    collection:'posts',depth:0,limit:12,sort:'-publishedOn',select:{title:true,slug:true},
    where:{and:[{tenant:{equals:tenantId}},{access:{equals:'public'}},{_status:{equals:'published'}},{publishedOn:{less_than_equal:new Date().toISOString()}}]},
    overrideAccess:false,req:{headers:new Headers({'x-tenant-id':'clearwater-cruisin'})}
  }).catch(()=>null):null
  const pool=stories?.docs.filter(s=>s.title && s.slug && /^[a-z0-9-]+$/i.test(s.slug))||[]
  const daily=pool.length?pool[Math.floor(Date.now()/86400000)%pool.length]:null
  const products = await payload.find({
    collection: 'products',
    draft: false,
    overrideAccess: true,
    limit: PRODUCTS_PER_PAGE,
    page,
    pagination: true,
    select: {
      title: true,
      slug: true,
      gallery: true,
      categories: true,
      priceInUSD: true,
      meta: true,
    },
    ...(sort ? { sort } : { sort: 'title' }),
    where: {
      and: [
        { _status: { equals: 'published' } } as any, // eslint-disable-line @typescript-eslint/no-explicit-any
        tenantFilter,
        { or: [
          { availableUntil: { exists: false } },
          { availableUntil: { greater_than: new Date().toISOString() } },
        ] },
        { or: [
          { inventory: { exists: false } },
          { inventory: { greater_than: 0 } },
          { enableVariants: { equals: true } },
        ] },
        ...(searchValue ? [{ title: { like: searchValue } }] : []),
        ...(categoryId ? [{ categories: { in: [categoryId] } }] : []),
      ],
    },
  })

  // Build a page URL that preserves the active filters (q/sort/category).
  const pageHref = (n: number) => {
    const p = new URLSearchParams()
    if (typeof searchValue === 'string' && searchValue) p.set('q', searchValue)
    if (typeof sort === 'string' && sort) p.set('sort', sort)
    if (typeof category === 'string' && category) p.set('category', category)
    if (n > 1) p.set('page', String(n))
    const qs = p.toString()
    return qs ? `/shop?${qs}` : '/shop'
  }

  const { totalDocs, totalPages, hasPrevPage, hasNextPage } = products
  const firstOnPage = totalDocs === 0 ? 0 : (page - 1) * PRODUCTS_PER_PAGE + 1
  const lastOnPage = (page - 1) * PRODUCTS_PER_PAGE + products.docs.length
  const resultsText = products.docs.length > 1 ? 'results' : 'result'

  return (
    <div>
      {preview && <CruisinPreview />}
      {daily && <aside className="mb-6 rounded-xl border p-4"><p className="text-xs uppercase tracking-wide text-muted-foreground">Today’s story from the road</p><Link className="mt-1 block text-lg font-semibold underline" href={'/posts/'+daily.slug}>{daily.title}</Link></aside>}
      {hosted&&<section className="mb-8 rounded-2xl bg-slate-950 p-7 text-white">
        <h1 className="text-2xl font-semibold">Official merchandise</h1>
        <p className="my-3 text-sm">Choose your size, check shipping and complete your order on {hosted.provider}.</p>
        <a className="inline-flex rounded-lg bg-amber-300 px-5 py-3 font-semibold text-slate-950" href={hosted.url} rel="noopener noreferrer" target="_blank">Shop on {hosted.provider} ↗</a>
      </section>}
      {tenant?.slug==='clearwater-cruisin' && !searchValue && <SignStudio />}
      {searchValue ? (
        <div className="mb-8 rounded-xl border border-border bg-card/60 p-6">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Shop Search</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {products.docs?.length === 0
              ? 'There are no products that match '
              : `Showing ${products.docs.length} ${resultsText} for `}
            <span className="font-semibold text-foreground">&quot;{searchValue}&quot;</span>
          </p>
        </div>
      ) : products.docs.length > 0 ? (
        <FeaturedProductsHero products={products.docs.slice(0, 4)} />
      ) : null}

      {!preview && !hosted && !searchValue && products.docs?.length === 0 && (
        <div className="rounded-lg border border-dashed border-border bg-card/50 p-12 text-center">
          <p className="mb-4 text-4xl">🛍️</p>
          <p className="text-lg font-medium text-foreground">Shop coming soon</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Check back soon or visit the community for updates.
          </p>
          <Link
            href="/community"
            className="mt-4 inline-block rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Visit Community
          </Link>
        </div>
      )}

      {products?.docs.length > 0 ? (
        <>
          <Grid className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {products.docs.map((product) => {
              return <ProductGridItem key={product.id} product={product} />
            })}
          </Grid>

          {totalPages > 1 && (
            <nav
              className="mt-10 flex items-center justify-between gap-4 border-t border-border pt-6"
              aria-label="Shop pagination"
            >
              <span className="text-sm text-muted-foreground">
                Showing {firstOnPage}–{lastOnPage} of {totalDocs} {resultsText}
              </span>
              <div className="flex items-center gap-2">
                {hasPrevPage ? (
                  <Link
                    href={pageHref(page - 1)}
                    rel="prev"
                    className="rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted"
                  >
                    ← Prev
                  </Link>
                ) : (
                  <span className="rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground/50">
                    ← Prev
                  </span>
                )}
                <span className="text-sm text-muted-foreground">
                  Page {page} of {totalPages}
                </span>
                {hasNextPage ? (
                  <Link
                    href={pageHref(page + 1)}
                    rel="next"
                    className="rounded-md border border-border px-3 py-1.5 text-sm font-medium hover:bg-muted"
                  >
                    Next →
                  </Link>
                ) : (
                  <span className="rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground/50">
                    Next →
                  </span>
                )}
              </div>
            </nav>
          )}
        </>
      ) : null}

      {/* Creator viral referral loop */}
      <section className="mt-16 rounded-2xl border border-dashed border-amber-500/30 bg-card/40 p-8 text-center sm:p-10">
        <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
          Run your own YouTube Channel or Creator Brand?
        </h3>
        <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
          Connect an existing store or import individual designs from Printify and Printful.
        </p>
        <div className="mt-5">
          <a
            href="https://spacesangels.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-6 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-amber-400"
          >
            ⚡ Open your free Angel OS Shop Now →
          </a>
        </div>
      </section>
    </div>
  )
}
