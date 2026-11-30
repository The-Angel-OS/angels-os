'use client'

import React, { useMemo, useState, useCallback } from 'react'
import { applyNavOrder, partitionNavItems } from '@/utilities/navPartition'

export interface DerivedSectionMeta {
  url: string
  label: string
  icon: string
  count?: number
  countLabel?: string
  alwaysAvailable?: boolean
  hint: string
}

export interface StudioNavOverrides {
  hidden: string[]
  pinned: string[]
  order?: string[]
  maxInline?: number
  hideMore?: boolean
}

interface DerivedSectionsPanelProps {
  initialOverrides: StudioNavOverrides
  sections: DerivedSectionMeta[]
}

const DEFAULT_MAX_INLINE = 6

export function DerivedSectionsPanel({
  initialOverrides,
  sections,
}: DerivedSectionsPanelProps) {
  const [overrides, setOverrides] = useState<StudioNavOverrides>(initialOverrides)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text })
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev))
    }, 3000)
  }, [])

  // Compute the current ordered list of derived sections
  const orderedSections = useMemo(() => {
    const wrapped = sections.map((s) => ({ ...s, link: { url: s.url } }))
    return applyNavOrder(wrapped, overrides.order)
  }, [sections, overrides.order])

  const hiddenSet = useMemo(() => new Set(overrides.hidden), [overrides.hidden])
  const pinnedSet = useMemo(() => new Set(overrides.pinned), [overrides.pinned])

  // Live Top-Bar Preview (mirrors HeaderClient partition logic)
  const preview = useMemo(() => {
    const visible = orderedSections.filter((s) => !hiddenSet.has(s.url))
    const demoteUrls = visible
      .filter((s) => !s.alwaysAvailable && (s.count ?? 0) === 0)
      .map((s) => s.url)
    const forcePrimaryUrls = visible
      .filter((s) => pinnedSet.has(s.url))
      .map((s) => s.url)
    return partitionNavItems(visible, {
      maxInline: overrides.maxInline ?? DEFAULT_MAX_INLINE,
      forcePrimaryUrls,
      demoteUrls,
    })
  }, [orderedSections, hiddenSet, pinnedSet, overrides.maxInline])

  const persist = useCallback(
    async (next: StudioNavOverrides, message: string) => {
      const snapshot = overrides
      setOverrides(next)
      setSaving(true)
      try {
        const res = await fetch('/api/nav-ops/overrides', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(next),
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
          setOverrides(snapshot)
          showToast('err', json?.error || `Save failed (HTTP ${res.status})`)
          return
        }
        if (json?.overrides) {
          setOverrides(json.overrides as StudioNavOverrides)
        }
        showToast('ok', message)
      } catch (err) {
        setOverrides(snapshot)
        showToast('err', err instanceof Error ? err.message : 'Network error')
      } finally {
        setSaving(false)
      }
    },
    [overrides, showToast],
  )

  const togglePin = useCallback(
    (url: string, label: string) => {
      const isPinned = pinnedSet.has(url)
      const nextPinned = isPinned
        ? overrides.pinned.filter((u) => u !== url)
        : [...overrides.pinned, url]
      // Pinning a hidden item automatically unhides it so intent is unambiguous
      const nextHidden = !isPinned
        ? overrides.hidden.filter((u) => u !== url)
        : overrides.hidden
      void persist(
        { ...overrides, pinned: nextPinned, hidden: nextHidden },
        isPinned ? `Unpinned ${label}` : `Pinned ${label} to top bar`,
      )
    },
    [overrides, pinnedSet, persist],
  )

  const toggleHide = useCallback(
    (url: string, label: string) => {
      const isHidden = hiddenSet.has(url)
      const nextHidden = isHidden
        ? overrides.hidden.filter((u) => u !== url)
        : [...overrides.hidden, url]
      const nextPinned = !isHidden
        ? overrides.pinned.filter((u) => u !== url)
        : overrides.pinned
      void persist(
        { ...overrides, hidden: nextHidden, pinned: nextPinned },
        isHidden ? `Restored ${label} to menu` : `Hidden ${label} from header`,
      )
    },
    [overrides, hiddenSet, persist],
  )

  const moveSection = useCallback(
    (index: number, direction: -1 | 1) => {
      const target = index + direction
      if (target < 0 || target >= orderedSections.length) return
      const nextOrder = orderedSections.map((s) => s.url)
      const [moved] = nextOrder.splice(index, 1)
      nextOrder.splice(target, 0, moved)
      void persist(
        { ...overrides, order: nextOrder },
        `Reordered ${orderedSections[index].label}`,
      )
    },
    [orderedSections, overrides, persist],
  )

  const updateMaxInline = useCallback(
    (raw: string) => {
      if (raw === '') {
        const next: StudioNavOverrides = {
          hidden: overrides.hidden,
          pinned: overrides.pinned,
          ...(overrides.order?.length ? { order: overrides.order } : {}),
          ...(overrides.hideMore ? { hideMore: true } : {}),
        }
        void persist(next, 'Top-bar cap reset to Auto (6)')
        return
      }
      const parsed = Math.max(0, Math.min(12, Math.floor(Number(raw))))
      if (!Number.isFinite(parsed)) return
      if (parsed === 0 && overrides.pinned.length === 0) {
        showToast('err', 'Pin at least one section before setting Max Inline to 0.')
        return
      }
      void persist(
        { ...overrides, maxInline: parsed },
        `Top-bar cap set to ${parsed} item${parsed === 1 ? '' : 's'}`,
      )
    },
    [overrides, persist, showToast],
  )

  const toggleHideMore = useCallback(() => {
    const nextHideMore = !overrides.hideMore
    const next: StudioNavOverrides = {
      hidden: overrides.hidden,
      pinned: overrides.pinned,
      ...(overrides.order?.length ? { order: overrides.order } : {}),
      ...(overrides.maxInline !== undefined ? { maxInline: overrides.maxInline } : {}),
      ...(nextHideMore ? { hideMore: true } : {}),
    }
    void persist(
      next,
      nextHideMore ? 'Hidden desktop "More ▾" overflow' : 'Restored "More ▾" overflow',
    )
  }, [overrides, persist])

  const resetAll = useCallback(() => {
    void persist({ hidden: [], pinned: [] }, 'Reset derived sections to default')
  }, [persist])

  const hasCustomOverrides =
    overrides.hidden.length > 0 ||
    overrides.pinned.length > 0 ||
    (overrides.order?.length ?? 0) > 0 ||
    overrides.maxInline !== undefined ||
    Boolean(overrides.hideMore)

  return (
    <aside className="rounded-xl border border-border bg-card shadow-sm flex flex-col">
      {/* Header */}
      <div className="border-b border-border px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold tracking-tight">
              Derived Sections &amp; Header Bar
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Pin, hide, or reorder auto-derived sections (Posts, Shop, Events, Book).
            </p>
          </div>
          {saving && (
            <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-medium text-primary">
              Saving…
            </span>
          )}
        </div>

        {/* Live Header Bar Preview */}
        <div className="mt-3 rounded-lg border border-border/80 bg-muted/30 px-3 py-2">
          <div className="mb-1.5 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
            <span>Live Header Bar Preview</span>
            <span>{preview.primary.length} primary{!overrides.hideMore && preview.overflow.length > 0 ? ` · ${preview.overflow.length} in More` : ''}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded bg-background px-2 py-0.5 font-medium border border-border/70">
              Home
            </span>
            {preview.primary.map((item) => (
              <span
                key={item.url}
                className={`rounded px-2 py-0.5 font-medium border ${
                  pinnedSet.has(item.url)
                    ? 'border-primary/40 bg-primary/10 text-primary'
                    : 'border-border/70 bg-background text-foreground'
                }`}
              >
                {item.label}
                {pinnedSet.has(item.url) ? ' 📌' : ''}
              </span>
            ))}
            {!overrides.hideMore && preview.overflow.length > 0 && (
              <span
                className="rounded border border-dashed border-border px-2 py-0.5 text-muted-foreground"
                title={preview.overflow.map((i) => i.label).join(', ')}
              >
                More ▾ ({preview.overflow.length})
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Toast */}
      {toast && (
        <div
          className={`mx-4 mt-3 rounded-md px-3 py-1.5 text-xs font-medium ${
            toast.kind === 'ok'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
              : 'bg-destructive/15 text-destructive border border-destructive/30'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Section Rows */}
      <div className="divide-y divide-border/60 px-2 py-1">
        {orderedSections.map((sec, idx) => {
          const isHidden = hiddenSet.has(sec.url)
          const isPinned = pinnedSet.has(sec.url)
          const isEmpty = !sec.alwaysAvailable && (sec.count ?? 0) === 0

          return (
            <div
              key={sec.url}
              className={`flex items-center justify-between gap-2 px-2 py-2.5 transition-opacity ${
                isHidden ? 'opacity-50' : ''
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm leading-none" aria-hidden="true">
                    {sec.icon}
                  </span>
                  <span className={`truncate text-sm font-medium ${isHidden ? 'line-through' : ''}`}>
                    {sec.label}
                  </span>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {sec.url}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                  {sec.countLabel ? (
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] font-medium ${
                        isEmpty
                          ? 'bg-muted text-muted-foreground'
                          : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {sec.countLabel}
                    </span>
                  ) : null}
                  {isHidden ? (
                    <span className="text-[10px] text-amber-600 dark:text-amber-400">
                      Hidden from header
                    </span>
                  ) : isPinned ? (
                    <span className="text-[10px] text-primary">Pinned to primary bar</span>
                  ) : isEmpty ? (
                    <span className="text-[10px]">Empty → auto in More</span>
                  ) : (
                    <span className="text-[10px] truncate">{sec.hint}</span>
                  )}
                </div>
              </div>

              {/* Action Controls: Up / Down / Pin / Hide */}
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={saving || idx === 0}
                  onClick={() => moveSection(idx, -1)}
                  title={`Move ${sec.label} up`}
                  className="rounded border border-border bg-background px-1.5 py-1 text-[11px] leading-none hover:bg-muted disabled:opacity-30"
                >
                  ↑
                </button>
                <button
                  type="button"
                  disabled={saving || idx === orderedSections.length - 1}
                  onClick={() => moveSection(idx, 1)}
                  title={`Move ${sec.label} down`}
                  className="rounded border border-border bg-background px-1.5 py-1 text-[11px] leading-none hover:bg-muted disabled:opacity-30"
                >
                  ↓
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => togglePin(sec.url, sec.label)}
                  title={isPinned ? `Unpin ${sec.label}` : `Pin ${sec.label} to primary bar`}
                  className={`rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                    isPinned
                      ? 'border-primary/40 bg-primary/15 text-primary'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {isPinned ? 'Pinned' : 'Pin'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => toggleHide(sec.url, sec.label)}
                  title={isHidden ? `Show ${sec.label}` : `Hide ${sec.label} from header`}
                  className={`rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                    isHidden
                      ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {isHidden ? 'Hidden' : 'Hide'}
                </button>
              </div>
            </div>
          )
        })}
      </div>

      {/* Footer Layout Controls */}
      <div className="mt-auto border-t border-border bg-muted/20 px-4 py-3 space-y-3 rounded-b-xl">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="menu-studio-max-inline" className="text-xs font-medium text-foreground">
            Max Inline Items
          </label>
          <select
            id="menu-studio-max-inline"
            disabled={saving}
            value={overrides.maxInline === undefined ? '' : String(overrides.maxInline)}
            onChange={(e) => updateMaxInline(e.target.value)}
            className="rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground"
          >
            <option value="">Auto ({DEFAULT_MAX_INLINE})</option>
            {[0, 2, 3, 4, 5, 6, 7, 8, 10, 12].map((n) => (
              <option key={n} value={String(n)}>
                {n === 0 ? '0 (Pinned only)' : String(n)}
              </option>
            ))}
          </select>
        </div>

        <label className="flex items-center justify-between gap-3 text-xs cursor-pointer">
          <span className="font-medium text-foreground">
            Hide desktop &ldquo;More ▾&rdquo; overflow
          </span>
          <input
            type="checkbox"
            disabled={saving}
            checked={Boolean(overrides.hideMore)}
            onChange={toggleHideMore}
            className="h-4 w-4 rounded border-border accent-primary"
          />
        </label>

        <div className="flex items-center justify-between pt-1 border-t border-border/60">
          <span className="text-[11px] text-muted-foreground">
            Changes apply live to header &amp; mobile nav
          </span>
          {hasCustomOverrides && (
            <button
              type="button"
              disabled={saving}
              onClick={resetAll}
              className="text-[11px] font-medium text-muted-foreground hover:text-destructive underline-offset-2 hover:underline"
            >
              Reset defaults
            </button>
          )}
        </div>
      </div>
    </aside>
  )
}
