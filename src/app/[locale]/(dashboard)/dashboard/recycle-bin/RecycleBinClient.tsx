'use client'

import React, { useMemo, useState } from 'react'
import Link from 'next/link'
import type { RecycleBinSummary, RecycleCollection } from '@/utilities/recycleBin'

interface RecycleBinClientProps {
  initialItems: RecycleBinSummary[]
}

const COLLECTION_META: Record<RecycleCollection, { label: string; icon: string; badge: string }> = {
  pages: {
    label: 'Page',
    icon: '📄',
    badge: 'border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400',
  },
  posts: {
    label: 'Post',
    icon: '📝',
    badge: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  },
  products: {
    label: 'Product',
    icon: '🛍️',
    badge: 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400',
  },
  spaces: {
    label: 'Space',
    icon: '💬',
    badge: 'border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400',
  },
}

export function RecycleBinClient({ initialItems }: RecycleBinClientProps) {
  const [items, setItems] = useState<RecycleBinSummary[]>(initialItems)
  const [tab, setTab] = useState<'all' | RecycleCollection>('all')
  const [search, setSearch] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [emptying, setEmptying] = useState(false)
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string; adminUrl?: string } | null>(null)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((item) => {
      if (tab !== 'all' && item.collection !== tab) return false
      if (!q) return true
      return (
        item.title.toLowerCase().includes(q) ||
        (item.slug || '').toLowerCase().includes(q) ||
        (item.deletedBy || '').toLowerCase().includes(q)
      )
    })
  }, [items, tab, search])

  const counts = useMemo(() => {
    const map: Record<string, number> = { all: items.length, pages: 0, posts: 0, products: 0, spaces: 0 }
    for (const i of items) map[i.collection] = (map[i.collection] || 0) + 1
    return map
  }, [items])

  const handleRestore = async (item: RecycleBinSummary) => {
    setBusyId(item.trashId)
    setBanner(null)
    try {
      const res = await fetch('/api/recycle-bin-ops/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashId: item.trashId }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setBanner({ kind: 'err', text: json?.message || `Restore failed (HTTP ${res.status})` })
        return
      }
      setItems((prev) => prev.filter((x) => x.trashId !== item.trashId))
      setBanner({
        kind: 'ok',
        text: `Restored "${json.title || item.title}" back to ${item.collection}!`,
        adminUrl: json.adminUrl,
      })
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Network error restoring item' })
    } finally {
      setBusyId(null)
    }
  }

  const handlePurge = async (item: RecycleBinSummary) => {
    if (!window.confirm(`Permanently purge "${item.title}" from the Recycle Bin? This cannot be undone.`)) {
      return
    }
    setBusyId(item.trashId)
    setBanner(null)
    try {
      const res = await fetch('/api/recycle-bin-ops/purge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashId: item.trashId }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setBanner({ kind: 'err', text: json?.message || `Purge failed (HTTP ${res.status})` })
        return
      }
      setItems((prev) => prev.filter((x) => x.trashId !== item.trashId))
      setBanner({ kind: 'ok', text: `Permanently purged "${item.title}".` })
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Network error purging item' })
    } finally {
      setBusyId(null)
    }
  }

  const handleEmptyBin = async () => {
    if (items.length === 0) return
    if (!window.confirm(`Permanently purge all ${items.length} item(s) in this portal's Recycle Bin?`)) {
      return
    }
    setEmptying(true)
    setBanner(null)
    try {
      const res = await fetch('/api/recycle-bin-ops/purge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purgeAll: true }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setBanner({ kind: 'err', text: json?.message || `Empty bin failed (HTTP ${res.status})` })
        return
      }
      setItems([])
      setBanner({ kind: 'ok', text: `Recycle Bin emptied (${json.purgedCount ?? 0} purged).` })
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Network error' })
    } finally {
      setEmptying(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Recycle Bin</h1>
          <p className="text-sm text-muted-foreground">
            Soft-deleted Pages, Posts, Products, and Spaces are safely archived here — point the healing wand and restore in one click.
          </p>
        </div>
        {items.length > 0 && (
          <button
            type="button"
            disabled={emptying}
            onClick={handleEmptyBin}
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/20 disabled:opacity-50"
          >
            {emptying ? 'Emptying…' : `Empty Bin (${items.length})`}
          </button>
        )}
      </div>

      {banner && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-4 py-3 text-sm ${
            banner.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-destructive/30 bg-destructive/10 text-destructive'
          }`}
        >
          <span>{banner.text}</span>
          {banner.adminUrl && (
            <Link
              href={banner.adminUrl}
              className="rounded-md bg-emerald-600 px-3 py-1 text-xs font-medium text-white hover:bg-emerald-500"
            >
              Open Restored Item →
            </Link>
          )}
        </div>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'all', label: `All (${counts.all})` },
              { key: 'pages', label: `Pages (${counts.pages})` },
              { key: 'posts', label: `Posts (${counts.posts})` },
              { key: 'products', label: `Products (${counts.products})` },
              { key: 'spaces', label: `Spaces (${counts.spaces})` },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                tab === t.key
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search deleted items…"
          className="h-8 w-52 rounded-md border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
        />
      </div>

      {/* Items List */}
      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/10 p-12 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 text-2xl">
            ✨
          </div>
          <h3 className="text-base font-semibold">
            {items.length === 0 ? 'Recycle Bin is spotless' : 'No deleted items match your filter'}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground max-w-md mx-auto">
            {items.length === 0
              ? 'Whenever a Page, Post, Product, or Space is deleted from this portal, a restorable snapshot lands here automatically.'
              : 'Try clearing your search or switching collection tabs.'}
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const meta = COLLECTION_META[item.collection]
            const isBusy = busyId === item.trashId
            return (
              <div
                key={item.trashId}
                className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-card p-4"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-muted text-lg">
                    {meta.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-sm font-semibold text-foreground">{item.title}</h3>
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${meta.badge}`}>
                        {meta.label}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {item.slug ? `/${item.slug} · ` : ''}
                      Deleted {new Date(item.deletedAt).toLocaleString()}
                      {item.deletedBy ? ` by ${item.deletedBy}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleRestore(item)}
                    className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    {isBusy ? 'Restoring…' : '🪄 Restore'}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handlePurge(item)}
                    className="rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-muted-foreground hover:border-destructive/40 hover:text-destructive disabled:opacity-50"
                  >
                    Purge
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
