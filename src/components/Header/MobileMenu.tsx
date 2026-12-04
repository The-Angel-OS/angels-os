'use client'

import type { Header } from '@/payload-types'

import { CMSLink } from '@/components/Link'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { useAuth } from '@/providers/Auth'
import { ArrowLeft, ChevronRight, MenuIcon, Search, X } from 'lucide-react'
import { ThemeToggle } from '@/providers/Theme/ThemeToggle'
import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import React, { useEffect, useMemo, useState } from 'react'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NavItemLike = any

interface Props {
  menu: Header['navItems']
  /** URLs the desktop bar pins to the front — /book, /shop, /donate, Join. */
  pinnedUrls?: string[]
  /** Owner-hidden urls. */
  hiddenUrls?: string[]
  /** URLs that overflow/demote into the "More" mega-menu group. */
  overflowUrls?: string[]
  siteName?: string
}

const GUARANTEED_MOBILE_LINKS: Array<{
  id: string
  link: { type: 'custom'; label: string; url: string; newTab: boolean }
}> = []

const SEARCHABLE_COLLECTION_URLS = new Set([
  '/posts',
  '/episodes',
  '/videos',
  '/shows',
  '/shop',
  '/events',
  '/works',
])

const ARCHIVE_FEED_URLS = new Set(['/posts', '/episodes', '/videos', '/shows'])

function getItemUrl(item: NavItemLike): string {
  const url = item?.link?.url
  if (typeof url === 'string' && url.trim()) return url.trim()
  const ref = item?.link?.reference?.value
  if (ref && typeof ref === 'object' && typeof ref.slug === 'string') {
    return ref.slug === 'home' ? '/' : `/${ref.slug}`
  }
  return ''
}

function getItemLabel(item: NavItemLike): string {
  return String(item?.link?.label || item?.label || getItemUrl(item) || 'Menu')
}

function isHomeItem(item: NavItemLike): boolean {
  const url = getItemUrl(item).toLowerCase()
  const label = getItemLabel(item).trim().toLowerCase()
  return url === '/' || url === '/home' || label === 'home'
}

/**
 * Filter any hidden URLs out of the mobile menu without force-injecting
 * legacy /learn or /works links onto portals that do not use them.
 */
export function withGuaranteedLinks(menu: NavItemLike[], hiddenUrls: string[] = []): NavItemLike[] {
  const base = Array.isArray(menu) ? [...menu] : []
  const hidden = new Set(hiddenUrls)
  const filtered = hidden.size
    ? base.filter((i) => !hidden.has(getItemUrl(i)))
    : base
  const urls = new Set(filtered.map((i) => getItemUrl(i)))
  for (const extra of GUARANTEED_MOBILE_LINKS) {
    if (!urls.has(extra.link.url) && !hidden.has(extra.link.url)) filtered.push(extra)
  }
  return filtered
}

/**
 * Canonical mobile menu ordering:
 *   1. Home (`/`) is ALWAYS first (never pushed below pinned revenue links).
 *   2. Pinned primary items next (in desktop pin order).
 *   3. Remaining primary items in their configured order.
 *   4. Overflow / demoted items grouped into a single `More` drill-down entry
 *      so secondary links never bloat the root mobile menu.
 */
export function orderMobileMenuItems(
  menu: NavItemLike[],
  pinnedUrls: string[] = [],
  hiddenUrls: string[] = [],
  overflowUrls: string[] = [],
): { primary: NavItemLike[]; overflow: NavItemLike[] } {
  const base = withGuaranteedLinks(menu, hiddenUrls)
  const overflowSet = new Set(overflowUrls)
  const pinRank = new Map(pinnedUrls.map((u, i) => [u, i]))

  const homeItems: NavItemLike[] = []
  const pinned: NavItemLike[] = []
  const rest: NavItemLike[] = []
  const overflow: NavItemLike[] = []

  for (const item of base) {
    const url = getItemUrl(item)
    if (isHomeItem(item)) {
      homeItems.push(item)
    } else if (overflowSet.has(url)) {
      overflow.push(item)
    } else if (pinRank.has(url)) {
      pinned.push(item)
    } else {
      rest.push(item)
    }
  }

  pinned.sort((a, b) => (pinRank.get(getItemUrl(a)) ?? 0) - (pinRank.get(getItemUrl(b)) ?? 0))

  return {
    primary: [...homeItems, ...pinned, ...rest],
    overflow,
  }
}

interface RemoteResult {
  id: string | number
  title: string
  url: string
  thumb?: string | null
  membersOnly?: boolean
}

export function MobileMenu({
  menu,
  pinnedUrls = [],
  hiddenUrls = [],
  overflowUrls = [],
  siteName,
}: Props) {
  const { user } = useAuth()

  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [isOpen, setIsOpen] = useState(false)
  const [activePanel, setActivePanel] = useState<NavItemLike | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [remoteResults, setRemoteResults] = useState<RemoteResult[] | null>(null)
  const [searchingRemote, setSearchingRemote] = useState(false)

  const { primary, overflow } = useMemo(
    () => orderMobileMenuItems(menu as NavItemLike[], pinnedUrls, hiddenUrls, overflowUrls),
    [menu, pinnedUrls, hiddenUrls, overflowUrls],
  )

  const rootItems = useMemo(() => {
    if (overflow.length === 0) return primary
    return [
      ...primary,
      {
        id: '__mobile-more__',
        link: { type: 'custom', label: 'More', url: '', newTab: false },
        children: overflow,
        isMoreGroup: true,
      },
    ]
  }, [primary, overflow])

  const isActive = (url?: string | null) =>
    url && url !== '/' ? pathname?.includes(url) : pathname === '/'

  const closeMobileMenu = () => {
    setIsOpen(false)
    setActivePanel(null)
    setSearchQuery('')
    setRemoteResults(null)
  }

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth > 768) {
        setIsOpen(false)
      }
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useEffect(() => {
    setIsOpen(false)
    setActivePanel(null)
    setSearchQuery('')
    setRemoteResults(null)
  }, [pathname, searchParams])

  // Live archive search when user types >= 2 chars inside Posts / Videos / Episodes / Shows mega-menu
  useEffect(() => {
    const panelUrl = activePanel ? getItemUrl(activePanel) : ''
    const q = searchQuery.trim()
    if (!activePanel || !ARCHIVE_FEED_URLS.has(panelUrl) || q.length < 2) {
      setRemoteResults(null)
      setSearchingRemote(false)
      return
    }

    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setSearchingRemote(true)
      try {
        const res = await fetch(`/api/archive-feed?q=${encodeURIComponent(q)}&limit=12`, {
          signal: controller.signal,
        })
        if (!res.ok) return
        const data = await res.json().catch(() => null)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const docs: any[] = Array.isArray(data?.docs) ? data.docs : []
        setRemoteResults(
          docs
            .filter((d) => d?.slug)
            .map((d) => ({
              id: d.id ?? d.slug,
              title: String(d.title || d.slug),
              url: `/posts/${d.slug}`,
              thumb:
                typeof d.meta?.image === 'object'
                  ? d.meta?.image?.sizes?.thumbnail?.url || d.meta?.image?.url || null
                  : null,
              membersOnly: d.access && d.access !== 'public',
            })),
        )
      } catch {
        // Ignore abort / network errors — client-side filtered children still render cleanly
      } finally {
        setSearchingRemote(false)
      }
    }, 250)

    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [activePanel, searchQuery])

  const openMegaPanel = (item: NavItemLike) => {
    setActivePanel(item)
    setSearchQuery('')
    setRemoteResults(null)
  }

  const hasSubmenu = (item: NavItemLike): boolean => {
    const children: NavItemLike[] = Array.isArray(item?.children) ? item.children : []
    const url = getItemUrl(item)
    return Boolean(item?.isMoreGroup || children.length > 0 || SEARCHABLE_COLLECTION_URLS.has(url))
  }

  // Filter active panel's children live
  const activePanelUrl = activePanel ? getItemUrl(activePanel) : ''
  const activePanelLabel = activePanel ? getItemLabel(activePanel) : ''
  const activePanelChildren: NavItemLike[] = useMemo(() => {
    if (!activePanel) return []
    const raw: NavItemLike[] = Array.isArray(activePanel.children) ? activePanel.children : []
    const q = searchQuery.trim().toLowerCase()
    if (!q) return raw.slice(0, 12)
    return raw.filter((c) => {
      const lbl = getItemLabel(c).toLowerCase()
      const u = getItemUrl(c).toLowerCase()
      return lbl.includes(q) || u.includes(q)
    })
  }, [activePanel, searchQuery])

  const activePanelTotalChildren = Array.isArray(activePanel?.children) ? activePanel.children.length : 0

  return (
    <Sheet
      onOpenChange={(open) => {
        setIsOpen(open)
        if (!open) {
          setActivePanel(null)
          setSearchQuery('')
          setRemoteResults(null)
        }
      }}
      open={isOpen}
    >
      <SheetTrigger
        aria-label="Open menu"
        className="relative flex h-11 w-11 items-center justify-center rounded-md border border-neutral-200 text-black transition-colors dark:border-neutral-700 dark:bg-black dark:text-white"
      >
        <MenuIcon className="h-4" />
      </SheetTrigger>

      <SheetContent side="left" className="flex h-full flex-col overflow-y-auto px-4 pb-10">
        <SheetHeader className="px-0 pt-4 pb-2 border-b border-border">
          <SheetTitle className="text-left">{siteName || 'Angel OS'}</SheetTitle>
          <SheetDescription className="sr-only">Site navigation menu</SheetDescription>
        </SheetHeader>

        {/* MEGA-MENU DRILL-DOWN VIEW */}
        {activePanel ? (
          <div className="flex flex-1 flex-col py-3">
            {/* Back + Section Title + View All */}
            <div className="mb-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setActivePanel(null)
                  setSearchQuery('')
                  setRemoteResults(null)
                }}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
              {activePanelUrl && !activePanel.isMoreGroup && (
                <Link
                  href={activePanelUrl}
                  onClick={closeMobileMenu}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  View All {activePanelLabel} →
                </Link>
              )}
            </div>

            <h3 className="mb-2.5 text-base font-bold tracking-tight">{activePanelLabel}</h3>

            {/* Collection Search Input */}
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search ${activePanelLabel}…`}
                className="w-full rounded-md border border-border bg-muted/40 py-2 pl-8 pr-8 text-sm outline-none focus:border-primary focus:bg-background"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Live Remote Search Results (for Posts/Videos/Episodes/Shows) */}
            {searchingRemote && (
              <p className="mb-2 text-xs text-muted-foreground">Searching {activePanelLabel}…</p>
            )}

            {remoteResults !== null ? (
              remoteResults.length > 0 ? (
                <ul className="flex flex-col divide-y divide-border/60">
                  {remoteResults.map((r) => (
                    <li key={String(r.id)}>
                      <Link
                        href={r.url}
                        onClick={closeMobileMenu}
                        className="flex items-center gap-2.5 py-2.5 text-sm hover:text-primary"
                      >
                        {r.thumb && (
                          <img
                            src={r.thumb}
                            alt=""
                            className="h-9 w-12 shrink-0 rounded object-cover border border-border/50"
                          />
                        )}
                        <span className="line-clamp-2 flex-1 font-medium">{r.title}</span>
                        {r.membersOnly && (
                          <span className="shrink-0 rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-600 dark:text-amber-400">
                            Members
                          </span>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="py-4 text-center text-xs text-muted-foreground">
                  No matching items found for &ldquo;{searchQuery}&rdquo;.
                </div>
              )
            ) : activePanelChildren.length > 0 ? (
              <ul className="flex flex-col divide-y divide-border/60">
                {activePanelChildren.map((c: NavItemLike, ci: number) => {
                  const childUrl = getItemUrl(c)
                  const childLabel = getItemLabel(c)
                  const childHasNested = Array.isArray(c.children) && c.children.length > 0
                  return (
                    <li key={c.id || `${activePanel.id}-c${ci}`}>
                      {childHasNested ? (
                        <button
                          type="button"
                          onClick={() => openMegaPanel(c)}
                          className="flex w-full items-center justify-between gap-2 py-2.5 text-left text-sm font-medium hover:text-primary"
                        >
                          <span className="truncate">{childLabel}</span>
                          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
                        </button>
                      ) : (
                        <Link
                          href={childUrl || '/'}
                          onClick={closeMobileMenu}
                          className="flex items-center gap-2.5 py-2.5 text-sm hover:text-primary"
                        >
                          {c.thumb && (
                            <img
                              src={c.thumb}
                              alt=""
                              className="h-9 w-12 shrink-0 rounded object-cover border border-border/50"
                            />
                          )}
                          <span className="line-clamp-2 flex-1 font-medium">{childLabel}</span>
                          {c.membersOnly && (
                            <span className="shrink-0 rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-amber-600 dark:text-amber-400">
                              Members
                            </span>
                          )}
                        </Link>
                      )}
                    </li>
                  )
                })}
              </ul>
            ) : (
              <div className="py-4 text-center text-xs text-muted-foreground">
                {searchQuery
                  ? `No quick matches for “${searchQuery}”.`
                  : `Browse all ${activePanelLabel.toLowerCase()} below.`}
              </div>
            )}

            {/* Full-collection search / browse CTA */}
            {activePanelUrl && !activePanel.isMoreGroup && (
              <div className="mt-4 border-t border-border pt-3">
                <Link
                  href={
                    searchQuery.trim()
                      ? `${activePanelUrl}?q=${encodeURIComponent(searchQuery.trim())}`
                      : activePanelUrl
                  }
                  onClick={closeMobileMenu}
                  className="flex w-full items-center justify-center rounded-md bg-primary/10 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/20"
                >
                  {searchQuery.trim()
                    ? `Search all ${activePanelLabel} for “${searchQuery.trim()}” →`
                    : activePanelTotalChildren > 12
                      ? `Browse all ${activePanelLabel} (${activePanelTotalChildren}+) →`
                      : `Open ${activePanelLabel} →`}
                </Link>
              </div>
            )}
          </div>
        ) : (
          /* ROOT MOBILE MENU (Clean, Home-first, Zero 30-40 Post Bloat) */
          <div className="py-3">
            {rootItems.length ? (
              <ul className="flex w-full flex-col divide-y divide-border/50">
                {rootItems.map((item) => {
                  const url = getItemUrl(item)
                  const label = getItemLabel(item)
                  const drillable = hasSubmenu(item)
                  const childCount = Array.isArray(item.children) ? item.children.length : 0

                  return (
                    <li className="py-1" key={item.id || url || label}>
                      {drillable ? (
                        isHomeItem(item) ? (
                          <div className="flex items-center justify-between gap-2 py-2">
                            <Link
                              href={url || '/'}
                              onClick={closeMobileMenu}
                              aria-current={isActive(url) ? 'page' : undefined}
                              className={`flex-1 text-base ${
                                isActive(url)
                                  ? 'font-semibold text-foreground'
                                  : 'font-medium text-foreground/90 hover:text-primary'
                              }`}
                            >
                              {label}
                            </Link>
                            <button
                              type="button"
                              aria-label={`Open ${label} submenu`}
                              onClick={() => openMegaPanel(item)}
                              className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2.5 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                              {childCount > 0 && <span>{childCount}</span>}
                              <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openMegaPanel(item)}
                            className="flex w-full items-center justify-between gap-2 py-2 text-left"
                          >
                            <span
                              className={`flex-1 text-base ${
                                isActive(url)
                                  ? 'font-semibold text-foreground'
                                  : 'font-medium text-foreground/90 hover:text-primary'
                              }`}
                            >
                              {label}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2.5 py-1 text-xs font-medium text-muted-foreground">
                              {childCount > 0 && <span>{childCount}</span>}
                              <ChevronRight className="h-3.5 w-3.5" />
                            </span>
                          </button>
                        )
                      ) : (
                        <div
                          className={`py-2 text-base ${
                            isActive(url)
                              ? 'font-semibold text-foreground [&_a]:text-foreground'
                              : 'font-medium'
                          }`}
                          aria-current={isActive(url) ? 'page' : undefined}
                        >
                          <CMSLink {...item.link} appearance="link" />
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </div>
        )}

        {/* Theme Toggle */}
        <div className="mt-2 border-t border-border pt-3">
          <ThemeToggle />
        </div>

        {/* Account Section */}
        {user ? (
          <div className="mt-4">
            <h2 className="text-lg font-semibold mb-3">My account</h2>
            <hr className="my-2" />
            <ul className="flex flex-col gap-2 text-sm">
              <li>
                <Link href="/dashboard" onClick={closeMobileMenu}>
                  Dashboard
                </Link>
              </li>
              <li>
                <Link href="/orders" onClick={closeMobileMenu}>
                  Orders
                </Link>
              </li>
              <li>
                <Link href="/account" onClick={closeMobileMenu}>
                  Manage account
                </Link>
              </li>
              <li className="mt-4">
                <Button asChild variant="outline" size="sm">
                  <Link href="/logout" onClick={closeMobileMenu}>
                    Log out
                  </Link>
                </Button>
              </li>
            </ul>
          </div>
        ) : (
          <div className="mt-4">
            <h2 className="text-lg font-semibold mb-3">My account</h2>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Button asChild className="w-full sm:flex-1" variant="outline">
                <Link href="/login" onClick={closeMobileMenu}>
                  Log in
                </Link>
              </Button>
              <span className="text-center text-sm text-muted-foreground">or</span>
              <Button asChild className="w-full sm:flex-1">
                <Link href="/create-account" onClick={closeMobileMenu}>
                  Create an account
                </Link>
              </Button>
            </div>
          </div>
        )}
      </SheetContent>
    </Sheet>
  )
}
