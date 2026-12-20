import { relayBurst } from './middleware/guardianRelay'
import type { NextFetchEvent } from 'next/server'
import { normalizedPath, reservedPath, recordProbe } from './middleware/guardPaths'
import createMiddleware from 'next-intl/middleware'
import { NextRequest, NextResponse } from 'next/server'
import { routing } from './i18n/routing'
import { detectTenantFromHostname } from './middleware/detectTenant'
import {
  checkAnonymousCrawlLimit,
  isBlockedBotUserAgent,
  isBlockedScannerPath,
} from './middleware/botFilter'
import { scrubObjectPrototype } from './utilities/deepMerge'
import {
  AB_COOKIE,
  AB_COOKIE_MAX_AGE,
  AB_HEADER,
  assignVariant,
  readVariant,
} from './utilities/abVariant'

/**
 * Angel OS Multi-Domain + i18n Middleware (Finly Pattern)
 *
 * Combines next-intl locale routing with hostname-based x-tenant-id injection.
 * Tenant detection delegated to detectTenant.ts for wildcard subdomain support.
 * See: https://finly.ch/engineering-blog/678698-zero-code-campaigns-how-we-built-a-multi-domain-lead-gen-engine-for-advisors
 *
 * Matcher covers /api routes so that x-tenant-id is propagated to all Payload
 * API handlers and custom endpoints. For /api paths we skip next-intl's i18n
 * routing (which would incorrectly redirect API calls) and only inject the
 * tenant header, then pass straight through.
 */
const TENANT_HEADER = 'x-tenant-id'

const handleI18nRouting = createMiddleware(routing)

export default async function middleware(request: NextRequest, context: NextFetchEvent) {
  if (request.nextUrl.pathname === '/sitemap.xml' && request.headers.get('host') === 'platform.spacesangels.com')
    return NextResponse.redirect('https://www.spacesangels.com/sitemap.xml', 308)
  // Self-heal any in-memory Object.prototype pollution immediately
  scrubObjectPrototype()

  const { pathname } = request.nextUrl
  const ua = request.headers.get('user-agent')

  // ── 1. Edge Scanner Path Block (<1ms, 0 DB queries) ───────────────────────
  // Drop WordPress/PHP/.env/VCS exploit probes before Next.js routing or
  // /[locale]/[...slug] page lookups ever run.
  const cleanPath = normalizedPath(pathname)
  const site = (request.headers.get('host') || '').split(':')[0]
  if (reservedPath(cleanPath, site) || isBlockedScannerPath(cleanPath)) {
    const event = recordProbe(site)
    if (event) console.warn(JSON.stringify(event))
    if (event?.event === 'guardian.probe_burst' && event.site !== 'other') {
      context.waitUntil(relayBurst(event.site, event.count))
    }
    return new NextResponse('Not Found', {
      status: 404,
      headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
    })
  }

  // Files used to skip middleware entirely. Preserve file delivery after filtering.
  if (pathname.includes('.')) return NextResponse.next()

  // ── 2. Edge Bad-Bot & AI Scraper Block ────────────────────────────────────
  // Allow /api/health and /api/stripe/webhooks regardless of UA; block known
  // AI training scrapers, SEO bulk crawlers, and CLI scanners everywhere else.
  if (
    !pathname.startsWith('/api/health') &&
    !pathname.startsWith('/api/stripe') &&
    isBlockedBotUserAgent(ua)
  ) {
    return new NextResponse('Forbidden', {
      status: 403,
      headers: { 'Cache-Control': 'public, max-age=86400' },
    })
  }

  // Block automated Server Action / Flight fuzzing from non-browser/bot clients
  if (request.headers.has('next-action') && (!ua || /bot|crawler|spider|curl|wget|python|http/i.test(ua))) {
    return new NextResponse('Forbidden', { status: 403 })
  }

  // ── 3. Anonymous Page Crawl Burst Limiter ─────────────────────────────────
  // Protect public SSR pages from disguised scrapers hammering hundreds of
  // pages per minute from a single IP using a spoofed browser User-Agent.
  const clientIp =
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip')
  if (
    !pathname.startsWith('/api') &&
    !pathname.startsWith('/admin') &&
    !pathname.startsWith('/dashboard') &&
    !request.cookies.has('payload-token')
  ) {
    const crawlCheck = checkAnonymousCrawlLimit(clientIp)
    if (!crawlCheck.allowed) {
      return new NextResponse('Too Many Requests', {
        status: 429,
        headers: { 'Retry-After': String(crawlCheck.retryAfterSeconds) },
      })
    }
  }

  const hostname = request.headers.get('host')?.split(':')[0] ?? 'localhost'

  // Redirect legacy default. subdomain to www.
  if (hostname === 'default.spacesangels.com' || hostname.startsWith('default.')) {
    const wwwHost = hostname.replace(/^default\./, 'www.')
    const url = request.nextUrl.clone()
    url.host = wwwHost
    return NextResponse.redirect(url, 301)
  }

  // Retire the /de locale without 404ing anyone who bookmarked it. `de` was
  // removed from routing.ts (see the note there); without this, every existing
  // /de/* URL — including ones sitting in chat history and browser history —
  // becomes a 404 instead of the English page it always actually was.
  // Also clears the sticky NEXT_LOCALE cookie that put people there.
  if (request.nextUrl.pathname === '/de' || request.nextUrl.pathname.startsWith('/de/')) {
    const url = request.nextUrl.clone()
    url.pathname = request.nextUrl.pathname.slice(3) || '/'
    const res = NextResponse.redirect(url, 308)
    res.cookies.set('NEXT_LOCALE', '', { path: '/', maxAge: 0 })
    return res
  }

  const tenantId = detectTenantFromHostname(hostname)

  // ── Edge auth gate for sensitive dashboard subtrees ──────────────────────────
  // /dashboard/admin/* and /dashboard/orders expose a portal's financials/orders/PII
  // and query with overrideAccess. The dashboard layout is auth-optional and a
  // segment-layout redirect did NOT gate reliably under Next 16, so an anonymous
  // visitor could read them by direct URL. This is the reliable belt: block requests
  // with no auth cookie at the edge (role enforcement still happens per-page via
  // requirePortalManager — defense in depth; a stale/forged cookie passes here but
  // fails Payload auth on the page). Redirect to /dashboard (public), locale-aware.
  {
    const { pathname } = request.nextUrl
    const m = pathname.match(/^\/([a-z]{2})(?=\/|$)/)
    const localePrefix =
      m && routing.locales.includes(m[1] as never) && m[1] !== routing.defaultLocale ? `/${m[1]}` : ''
    const pathNoLocale = localePrefix ? pathname.slice(localePrefix.length) : pathname
    if (
      (pathNoLocale.startsWith('/dashboard/admin') || pathNoLocale.startsWith('/dashboard/orders')) &&
      !request.cookies.has('payload-token')
    ) {
      const url = request.nextUrl.clone()
      url.pathname = `${localePrefix}/dashboard`
      url.search = ''
      return NextResponse.redirect(url)
    }
  }

  const requestHeaders = new Headers(request.headers)
  // Only set header if we resolved a tenant (null means platform/admin context)
  if (tenantId) {
    requestHeaders.set(TENANT_HEADER, tenantId)
  }

  // The rendered path, for the Site Log. A server component can read headers but
  // not the URL it is rendering, so the one place that knows both has to say so.
  requestHeaders.set('x-pathname', request.nextUrl.pathname)

  // ── A/B bucket ──────────────────────────────────────────────────────────────
  // Assigned once per visitor and forwarded as a header, because the cookie set
  // on THIS response is not readable on THIS request — and the first request is
  // the landing page, which is the one an experiment is usually about.
  const existingVariant = readVariant(request.cookies.get(AB_COOKIE)?.value)
  const variant = existingVariant ?? assignVariant()
  requestHeaders.set(AB_HEADER, variant)

  // Propagate real client IP from Cloudflare for downstream rate limiting
  const cfIp = request.headers.get('cf-connecting-ip')
  if (cfIp) {
    requestHeaders.set('x-real-ip', cfIp)
  }

  // For /api and /admin routes: inject tenant header and pass through.
  // Do NOT run i18n routing — it would incorrectly locale-redirect these paths.
  // /admin needs x-tenant-id so the PayloadAdminLEO component and
  // any server-side admin rendering know the current tenant context.
  if (
    request.nextUrl.pathname.startsWith('/api') ||
    request.nextUrl.pathname.startsWith('/admin')
  ) {
    return NextResponse.next({ request: { headers: requestHeaders } })
  }

  const modifiedRequest = new NextRequest(request.url, { headers: requestHeaders })
  const response = handleI18nRouting(modifiedRequest)

  // Persist a NEW bucket so the visitor stays in it. Written only when it was
  // just assigned — rewriting it on every request would slide the expiry forward
  // forever and, worse, re-issue it on the request that follows a manual clear.
  // Not httpOnly: a client-side experiment (a swapped headline, a different CTA)
  // has to be able to read which arm it is in.
  if (!existingVariant && response) {
    response.cookies.set(AB_COOKIE, variant, {
      maxAge: AB_COOKIE_MAX_AGE,
      httpOnly: false,
      sameSite: 'lax',
      secure: request.nextUrl.protocol === 'https:',
      path: '/',
    })
  }

  // ── Affiliate attribution ───────────────────────────────────────────────────
  // ?ref=<partner code> sets a first-party cookie that the Orders beforeChange
  // hook reads at checkout. Last click wins (the standard), 30 days.
  //
  // Set here rather than on the landing page because a partner's link may point
  // at ANY page — the whole point of `showInNav: false` landing pages is that
  // there will be more of them — and a page component can't set a cookie during
  // render anyway.
  const ref = request.nextUrl.searchParams.get('ref')
  if (ref && response) {
    const code = ref.trim().toLowerCase().slice(0, 64)
    // Codes are ours: lowercase alphanumerics and dashes. Anything else is
    // someone probing, and it never reaches the database.
    if (/^[a-z0-9][a-z0-9-]*$/.test(code)) {
      response.cookies.set(
        'aos_ref',
        JSON.stringify({ c: code, t: new Date().toISOString(), p: request.nextUrl.pathname }),
        {
          maxAge: 60 * 60 * 24 * 30,
          httpOnly: true,
          sameSite: 'lax',
          secure: request.nextUrl.protocol === 'https:',
          path: '/',
        },
      )
    }
  }

  return response
}

export const config = {
  matcher: [
    /*
     * Match all pathnames except:
     * - _next, _vercel (other files pass through after the path guard)
     * - /api/auth/complete, /api/auth/set-cookie (OAuth cookie endpoints —
     *   must be fully excluded so middleware never wraps/interferes with
     *   their Set-Cookie headers. See attempt #10 in auth/complete/route.ts)
     * NOTE: Both /api and /admin ARE included so that x-tenant-id is injected
     * into all Payload API requests and the admin panel. The /admin path is
     * handled like /api (header injection, no i18n routing) so that the
     * PayloadAdminLEO component and admin server rendering know the tenant.
     */
    '/((?!_next|_vercel|api/auth/complete|api/auth/set-cookie|api/auth/clear-cookie).*)',
  ],
}
