'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'

interface RedirectItem {
  id: string | number
  from: string
  toUrl: string
  toType: string
  type: string
  updatedAt: string
}

export function RedirectsManagerClient() {
  const [items, setItems] = useState<RedirectItem[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [fromInput, setFromInput] = useState('')
  const [toInput, setToInput] = useState('')
  const [typeInput, setTypeInput] = useState<'301' | '302'>('301')
  const [submitting, setSubmitting] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [banner, setBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/redirects-ops/list')
      const json = await res.json().catch(() => ({}))
      if (res.ok) setItems(json.items || [])
      else setBanner({ kind: 'err', text: json?.message || `Failed to load redirects (HTTP ${res.status})` })
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Network error' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (i) => i.from.toLowerCase().includes(q) || i.toUrl.toLowerCase().includes(q),
    )
  }, [items, search])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    setBanner(null)
    try {
      const res = await fetch('/api/redirects-ops/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: fromInput, toUrl: toInput, type: typeInput }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setBanner({ kind: 'err', text: json?.message || `Create failed (HTTP ${res.status})` })
        return
      }
      if (json.item) {
        setItems((prev) => [json.item, ...prev])
      }
      setFromInput('')
      setToInput('')
      setBanner({ kind: 'ok', text: `Added ${typeInput} redirect: ${json.item?.from} → ${json.item?.toUrl}` })
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Network error' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (item: RedirectItem) => {
    setDeletingId(String(item.id))
    setBanner(null)
    try {
      const res = await fetch('/api/redirects-ops/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setBanner({ kind: 'err', text: json?.message || `Delete failed (HTTP ${res.status})` })
        return
      }
      setItems((prev) => prev.filter((x) => String(x.id) !== String(item.id)))
      setBanner({ kind: 'ok', text: `Deleted redirect for ${item.from}` })
    } catch (err) {
      setBanner({ kind: 'err', text: err instanceof Error ? err.message : 'Network error' })
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">URL Mappings &amp; 301 Redirects</h1>
          <p className="text-sm text-muted-foreground">
            Powered by official <code>@payloadcms/plugin-redirects</code> — preserve SEO rankings when migrating from WordPress/Squarespace or renaming page slugs.
          </p>
        </div>
        <Link
          href="/admin/collections/redirects"
          className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
        >
          Open in Payload Admin ↗
        </Link>
      </div>

      {banner && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            banner.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-destructive/30 bg-destructive/10 text-destructive'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Add Redirect Form */}
      <form
        onSubmit={handleCreate}
        className="rounded-lg border border-border bg-card p-4 grid gap-3 md:grid-cols-[1fr_1fr_130px_auto] items-end"
      >
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">
            Old / Incoming Path
          </label>
          <input
            type="text"
            required
            value={fromInput}
            onChange={(e) => setFromInput(e.target.value)}
            placeholder="/old-about-us"
            className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">
            Destination Path or URL
          </label>
          <input
            type="text"
            required
            value={toInput}
            onChange={(e) => setToInput(e.target.value)}
            placeholder="/about or https://..."
            className="h-9 w-full rounded-md border border-border bg-background px-3 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">HTTP Code</label>
          <select
            value={typeInput}
            onChange={(e) => setTypeInput(e.target.value === '302' ? '302' : '301')}
            className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
          >
            <option value="301">301 Permanent</option>
            <option value="302">302 Temporary</option>
          </select>
        </div>
        <button
          type="submit"
          disabled={submitting}
          className="h-9 rounded-md bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {submitting ? 'Adding…' : '+ Add Redirect'}
        </button>
      </form>

      {/* Search + Table */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            {items.length} redirect rule{items.length !== 1 ? 's' : ''} configured
          </span>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter redirects…"
            className="h-8 w-52 rounded-md border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
          />
        </div>

        {loading ? (
          <div className="rounded-lg border border-border bg-card p-10 text-center text-sm text-muted-foreground">
            Loading redirects…
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-muted/10 p-10 text-center text-sm text-muted-foreground">
            {items.length === 0
              ? 'No URL redirects configured yet. Add one above to map legacy URLs to new pages.'
              : 'No redirects match your filter.'}
          </div>
        ) : (
          <div className="rounded-lg border border-border bg-card overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-muted/30 text-muted-foreground">
                  <th className="px-4 py-2.5 font-semibold">From</th>
                  <th className="px-4 py-2.5 font-semibold">Destination</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((item) => (
                  <tr key={String(item.id)} className="hover:bg-muted/20">
                    <td className="px-4 py-3 font-mono font-medium text-foreground">{item.from}</td>
                    <td className="px-4 py-3 font-mono text-muted-foreground">{item.toUrl}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                          item.type === '301'
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                            : 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {item.type}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        disabled={deletingId === String(item.id)}
                        onClick={() => handleDelete(item)}
                        className="rounded border border-border px-2 py-1 text-[11px] text-muted-foreground hover:border-destructive/40 hover:text-destructive disabled:opacity-50"
                      >
                        {deletingId === String(item.id) ? 'Deleting…' : 'Delete'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
