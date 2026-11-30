'use client'

import React from 'react'
import { Search, X } from 'lucide-react'

export type MediaTypeFilter = 'all' | 'image' | 'video' | 'document'

const DEFAULT_TABS: Array<{ key: MediaTypeFilter; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'image', label: 'Images' },
  { key: 'video', label: 'Videos' },
  { key: 'document', label: 'Documents' },
]

interface MediaFilterBarProps {
  query: string
  onQueryChange: (next: string) => void
  typeFilter: MediaTypeFilter
  onTypeFilterChange: (next: MediaTypeFilter) => void
  searchPlaceholder?: string
  rightSlot?: React.ReactNode
}

/**
 * Shared filter toolbar used by both /dashboard/media and the Spaces FilesBrowser.
 */
export function MediaFilterBar({
  query,
  onQueryChange,
  typeFilter,
  onTypeFilterChange,
  searchPlaceholder = 'Filter by filename…',
  rightSlot,
}: MediaFilterBarProps) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        {DEFAULT_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => onTypeFilterChange(t.key)}
            className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              typeFilter === t.key
                ? 'bg-primary text-primary-foreground'
                : 'border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="h-8 w-52 rounded-md border border-border bg-background pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange('')}
              aria-label="Clear filter"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
        {rightSlot}
      </div>
    </div>
  )
}
