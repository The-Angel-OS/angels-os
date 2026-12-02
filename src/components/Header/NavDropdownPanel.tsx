'use client'

import React, { useMemo, useState } from 'react'
import Link from 'next/link'
import { Search, X, ArrowRight } from 'lucide-react'
import { NavigationMenuLink } from '@/components/ui/navigation-menu'
import { cn } from '@/utilities/cn'

export interface NavDropdownItem {
  id?: string
  image?: string | null
  membersOnly?: boolean
  link?: {
    type?: string | null
    label?: string | null
    url?: string | null
    newTab?: boolean | null
    reference?: unknown
  }
}

interface NavDropdownPanelProps {
  parentItem: NavDropdownItem
  childrenItems: NavDropdownItem[]
  resolveHref: (link: NavDropdownItem['link']) => string
  isActive: (url?: string | null) => boolean
  /** Max items rendered before user types a filter query (keeps tall menus clean). */
  defaultVisibleCount?: number
  /** Optional override for minimum child count required to show the inline search bar. Defaults to overflow (`> defaultVisibleCount`). */
  searchThreshold?: number
  /** Omit the top "All <Parent>" row (e.g. for the synthetic "More" overflow menu). */
  hideParentHeader?: boolean
}

/**
 * Filterable single-scroll dropdown panel for Header menus (Posts, Episodes, Shows, Shop, Home, More).
 *
 * - Eliminates nested double scrollbars (outer wrapper is overflow-hidden; single
 *   inner list scrolls smoothly at max-h-[340px]).
 * - Preserves 36x36 rounded thumbnails and Members-only pills.
 * - Shows an instant filter input as overflow whenever a menu exceeds `defaultVisibleCount`,
 *   searching across all loaded items without a network round-trip.
 */
export const NavDropdownPanel: React.FC<NavDropdownPanelProps> = ({
  parentItem,
  childrenItems,
  resolveHref,
  isActive,
  defaultVisibleCount = 8,
  searchThreshold,
  hideParentHeader = false,
}) => {
  const [query, setQuery] = useState('')
  const trimmed = query.trim().toLowerCase()

  const hasThumbnails = useMemo(
    () => childrenItems.some((c) => Boolean(c.image)),
    [childrenItems],
  )
  // Search appears automatically as overflow whenever a menu exceeds the visible item cap.
  const showSearch =
    typeof searchThreshold === 'number'
      ? childrenItems.length >= searchThreshold
      : childrenItems.length > defaultVisibleCount

  const filteredChildren = useMemo(() => {
    if (!trimmed) return childrenItems.slice(0, defaultVisibleCount)
    return childrenItems.filter((c) => {
      const label = (c.link?.label || '').toLowerCase()
      const url = (c.link?.url || '').toLowerCase()
      return label.includes(trimmed) || url.includes(trimmed)
    })
  }, [childrenItems, trimmed, defaultVisibleCount])

  const parentHref = resolveHref(parentItem.link)
  const parentLabel = parentItem.link?.label || 'All'
  const searchArchiveHref =
    trimmed &&
    (parentHref === '/posts' ||
      parentHref === '/shows' ||
      parentHref === '/videos' ||
      parentHref === '/episodes' ||
      parentHref === '/shop')
      ? `${parentHref}?q=${encodeURIComponent(query.trim())}`
      : parentHref

  return (
    <div
      className={cn(
        'flex flex-col overflow-hidden text-start',
        hasThumbnails || showSearch ? 'w-80 sm:w-96' : 'w-60',
      )}
    >
      {/* Inline instant filter bar for rich menus (Posts, Episodes, Shop, large Page trees) */}
      {showSearch && (
        <div className="border-b border-border/70 p-2 bg-muted/25">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                // Keep Radix NavigationMenu from stealing keystrokes while typing
                e.stopPropagation()
              }}
              placeholder={`Filter ${parentLabel.toLowerCase()}...`}
              aria-label={`Filter ${parentLabel}`}
              className="w-full rounded-md border border-border bg-background py-1.5 pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
            {query && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setQuery('')
                }}
                aria-label="Clear filter"
                className="absolute right-2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Single clean scroll container — no nested double sliders */}
      <ul className="flex flex-col gap-0.5 p-1.5 max-h-[340px] overflow-y-auto overscroll-contain">
        {/* Top parent link (only when not actively filtering and not hidden) */}
        {!trimmed && !hideParentHeader && (
          <li className="border-b border-border/50 pb-1 mb-0.5">
            <NavigationMenuLink
              asChild
              active={isActive(parentItem.link?.url)}
              className="flex flex-row w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-start text-xs font-semibold uppercase tracking-wider"
            >
              <Link
                href={parentHref}
                {...(parentItem.link?.newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
              >
                <span className="truncate">All {parentLabel}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-70" />
              </Link>
            </NavigationMenuLink>
          </li>
        )}

        {filteredChildren.length === 0 ? (
          <li className="px-3 py-4 text-center text-xs text-muted-foreground space-y-2">
            <p>No matches in recent {parentLabel.toLowerCase()}.</p>
            <Link
              href={searchArchiveHref}
              className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
            >
              Browse full {parentLabel} archive
              <ArrowRight className="h-3 w-3" />
            </Link>
          </li>
        ) : (
          filteredChildren.map((c, ci) => (
            <li key={c.id || `${parentItem.id}-c${ci}`}>
              <NavigationMenuLink
                asChild
                active={isActive(c.link?.url)}
                className="flex flex-row w-full items-center justify-start gap-2.5 rounded-md px-2 py-1.5 text-start text-xs font-medium tracking-wide"
              >
                <Link
                  href={resolveHref(c.link)}
                  {...(c.link?.newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                >
                  {c.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={c.image}
                      alt=""
                      className="h-9 w-9 flex-shrink-0 rounded-md object-cover border border-border/50"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none'
                      }}
                    />
                  ) : null}
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate text-start',
                      c.image ? 'normal-case text-[13px] font-medium' : 'uppercase tracking-wider',
                    )}
                  >
                    {c.link?.label}
                  </span>
                  {c.membersOnly && (
                    <span
                      className="ml-auto shrink-0 rounded-full border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400"
                      title="Members-only"
                    >
                      Members
                    </span>
                  )}
                </Link>
              </NavigationMenuLink>
            </li>
          ))
        )}
      </ul>

      {/* Compact footer when more items exist than the default visible cap */}
      {!trimmed && childrenItems.length > defaultVisibleCount && (
        <div className="border-t border-border/70 bg-muted/25 px-3 py-2 flex items-center justify-between text-[11px] text-muted-foreground">
          <span>
            Showing {defaultVisibleCount} of {childrenItems.length}
          </span>
          {!hideParentHeader && (
            <Link
              href={parentHref}
              className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
            >
              View all
              <ArrowRight className="h-3 w-3" />
            </Link>
          )}
        </div>
      )}
    </div>
  )
}
