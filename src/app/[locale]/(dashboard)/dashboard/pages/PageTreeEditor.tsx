'use client'

import React, { useMemo, useState, useCallback } from 'react'
import Link from 'next/link'
import {
  buildPageTree,
  comparePageNavOrder,
  computeSiblingNudge,
  computeSiblingReorder,
  normalizeParentId,
  wouldCreateCycle,
  type PageTreeItem,
  type PageTreeNode,
} from '@/utilities/pageTree'
import type { PageAccessLevel } from '@/utilities/pageAccess'

interface PageTreeEditorProps {
  initialPages: PageTreeItem[]
  prefix: string
}

type DropZone = 'before' | 'inside' | 'after'

interface DragTarget {
  id: string
  zone: DropZone
}

const ACCESS_META: Record<string, { label: string; short: string; badgeClass: string }> = {
  public: {
    label: 'Public — anyone',
    short: 'Public',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  },
  authenticated: {
    label: 'Signed-in users',
    short: 'Signed-in',
    badgeClass: 'border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400',
  },
  members: {
    label: 'Members only',
    short: 'Members',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400',
  },
  good_standing: {
    label: 'Good standing',
    short: 'Good Standing',
    badgeClass: 'border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400',
  },
}

const STATUS_BADGE: Record<string, string> = {
  published: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30',
  draft: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30',
}

export function PageTreeEditor({ initialPages, prefix }: PageTreeEditorProps) {
  const [pages, setPages] = useState<PageTreeItem[]>(initialPages)
  const [search, setSearch] = useState('')
  const [filterMode, setFilterMode] = useState<'all' | 'published' | 'draft' | 'in_nav' | 'gated'>('all')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dragTarget, setDragTarget] = useState<DragTarget | null>(null)
  const [rootDropActive, setRootDropActive] = useState(false)
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null)
  const [labelDraft, setLabelDraft] = useState('')
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text })
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev))
    }, 3200)
  }, [])

  const persistUpdates = useCallback(
    async (
      updates: Array<{
        id: string | number
        parent?: string | number | null
        navOrder?: number | null
        showInNav?: boolean
        navLabel?: string | null
        access?: PageAccessLevel | string
      }>,
      successMsg: string,
    ) => {
      if (updates.length === 0) return
      const snapshot = pages

      // Optimistic local state patch
      const patchMap = new Map(updates.map((u) => [String(u.id), u]))
      setPages((prev) =>
        prev.map((p) => {
          const patch = patchMap.get(String(p.id))
          if (!patch) return p
          return {
            ...p,
            ...('parent' in patch ? { parent: patch.parent ?? null } : {}),
            ...('navOrder' in patch ? { navOrder: patch.navOrder ?? null } : {}),
            ...('showInNav' in patch ? { showInNav: Boolean(patch.showInNav) } : {}),
            ...('navLabel' in patch ? { navLabel: patch.navLabel ?? null } : {}),
            ...('access' in patch ? { access: String(patch.access || 'public') } : {}),
          }
        }),
      )

      setSaving(true)
      try {
        const res = await fetch('/api/page-tree-ops/update', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ updates }),
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok) {
          setPages(snapshot)
          showToast('err', json?.message || `Save failed (HTTP ${res.status})`)
          return
        }
        showToast('ok', successMsg)
      } catch (err) {
        setPages(snapshot)
        showToast('err', err instanceof Error ? err.message : 'Network error saving page tree')
      } finally {
        setSaving(false)
      }
    },
    [pages, showToast],
  )

  const filteredPages = useMemo(() => {
    const q = search.trim().toLowerCase()
    return pages.filter((p) => {
      if (filterMode === 'published' && p._status !== 'published') return false
      if (filterMode === 'draft' && p._status !== 'draft') return false
      if (filterMode === 'in_nav' && !p.showInNav) return false
      if (filterMode === 'gated' && (p.access || 'public') === 'public') return false
      if (!q) return true
      return (
        p.title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        (p.navLabel || '').toLowerCase().includes(q)
      )
    })
  }, [pages, search, filterMode])

  const tree = useMemo(() => buildPageTree(filteredPages), [filteredPages])
  const fullTree = useMemo(() => buildPageTree(pages), [pages])

  // Live menu preview derived from published + showInNav pages
  const menuPreview = useMemo(() => {
    const navPages = pages.filter((p) => p._status === 'published' && p.showInNav && p.slug !== 'home')
    return buildPageTree(navPages)
  }, [pages])

  const stats = useMemo(() => {
    let inNav = 0
    let gated = 0
    let nested = 0
    for (const p of pages) {
      if (p.showInNav) inNav++
      if ((p.access || 'public') !== 'public') gated++
      if (normalizeParentId(p.parent)) nested++
    }
    return { total: pages.length, inNav, gated, nested }
  }, [pages])

  const toggleCollapse = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const collapseAll = () => {
    const parentIds = new Set<string>()
    for (const p of pages) {
      const pid = normalizeParentId(p.parent)
      if (pid) parentIds.add(pid)
    }
    setCollapsed(parentIds)
  }

  const expandAll = () => setCollapsed(new Set())

  const handleToggleNav = (node: PageTreeNode) => {
    const nextVal = !node.showInNav
    void persistUpdates(
      [{ id: node.id, showInNav: nextVal }],
      nextVal ? `"${node.title}" added to menu` : `"${node.title}" hidden from menu`,
    )
  }

  const handleAccessChange = (node: PageTreeNode, nextAccess: string) => {
    const label = ACCESS_META[nextAccess]?.short || nextAccess
    void persistUpdates(
      [{ id: node.id, access: nextAccess }],
      `"${node.title}" access set to ${label}`,
    )
  }

  const handlePromoteToRoot = (node: PageTreeNode) => {
    void persistUpdates(
      [{ id: node.id, parent: null }],
      `"${node.title}" moved to top level`,
    )
  }

  const handleNudge = (node: PageTreeNode, direction: 'up' | 'down') => {
    const parentKey = normalizeParentId(node.parent)
    const siblings = pages.filter((p) => normalizeParentId(p.parent) === parentKey)
    const updates = computeSiblingNudge(siblings, node.id, direction)
    if (updates.length === 0) return
    void persistUpdates(updates, `Reordered "${node.title}"`)
  }

  const handleSaveLabel = (node: PageTreeNode) => {
    const trimmed = labelDraft.trim()
    setEditingLabelId(null)
    if ((trimmed || null) === (node.navLabel || null)) return
    void persistUpdates(
      [{ id: node.id, navLabel: trimmed || null }],
      trimmed ? `Menu label set to "${trimmed}"` : `Reset menu label to "${node.title}"`,
    )
  }

  // Drag & Drop handlers
  const handleDragStart = (e: React.DragEvent, id: string) => {
    setDraggedId(id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', id)
  }

  const handleDragEnd = () => {
    setDraggedId(null)
    setDragTarget(null)
    setRootDropActive(false)
  }

  const handleRowDragOver = (e: React.DragEvent, targetId: string) => {
    if (!draggedId || draggedId === targetId) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'

    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const offsetY = e.clientY - rect.top
    const ratio = rect.height > 0 ? offsetY / rect.height : 0.5

    let zone: DropZone = 'inside'
    if (ratio < 0.28) zone = 'before'
    else if (ratio > 0.72) zone = 'after'

    setDragTarget((prev) => (prev?.id === targetId && prev.zone === zone ? prev : { id: targetId, zone }))
  }

  const handleRowDrop = (e: React.DragEvent, targetNode: PageTreeNode) => {
    e.preventDefault()
    const activeDragId = draggedId || e.dataTransfer.getData('text/plain')
    const zone = dragTarget?.id === String(targetNode.id) ? dragTarget.zone : 'inside'
    setDraggedId(null)
    setDragTarget(null)
    setRootDropActive(false)

    if (!activeDragId || activeDragId === String(targetNode.id)) return
    const draggedPage = pages.find((p) => String(p.id) === activeDragId)
    if (!draggedPage) return

    if (zone === 'inside') {
      if (wouldCreateCycle(pages, draggedPage.id, targetNode.id)) {
        showToast('err', 'Cannot nest a page inside itself or its own child.')
        return
      }
      // Auto-expand the target so the user sees the newly nested child
      setCollapsed((prev) => {
        const next = new Set(prev)
        next.delete(String(targetNode.id))
        return next
      })
      const existingChildren = pages
        .filter((p) => normalizeParentId(p.parent) === String(targetNode.id) && String(p.id) !== activeDragId)
        .sort(comparePageNavOrder)
      const nextOrder = (existingChildren.length + 1) * 10
      void persistUpdates(
        [{ id: draggedPage.id, parent: targetNode.id, navOrder: nextOrder }],
        `Nested "${draggedPage.title}" under "${targetNode.title}"`,
      )
      return
    }

    // Reorder before/after targetNode within targetNode's parent group
    const targetParentKey = normalizeParentId(targetNode.parent)
    if (targetParentKey && wouldCreateCycle(pages, draggedPage.id, targetParentKey)) {
      showToast('err', 'Cannot move a parent inside one of its own descendants.')
      return
    }

    const sameGroup = pages.filter(
      (p) => normalizeParentId(p.parent) === targetParentKey || String(p.id) === activeDragId,
    )
    const reordered = computeSiblingReorder(sameGroup, draggedPage.id, targetNode.id, zone)
    if (reordered.length === 0) return

    const batch = reordered.map((u) =>
      String(u.id) === activeDragId
        ? { id: u.id, navOrder: u.navOrder, parent: targetNode.parent ?? null }
        : { id: u.id, navOrder: u.navOrder },
    )
    void persistUpdates(batch, `Moved "${draggedPage.title}" ${zone} "${targetNode.title}"`)
  }

  const handleRootDrop = (e: React.DragEvent) => {
    e.preventDefault()
    const activeDragId = draggedId || e.dataTransfer.getData('text/plain')
    setDraggedId(null)
    setDragTarget(null)
    setRootDropActive(false)

    if (!activeDragId) return
    const draggedPage = pages.find((p) => String(p.id) === activeDragId)
    if (!draggedPage || !normalizeParentId(draggedPage.parent)) return

    const rootSiblings = pages.filter((p) => !normalizeParentId(p.parent))
    const nextOrder = (rootSiblings.length + 1) * 10
    void persistUpdates(
      [{ id: draggedPage.id, parent: null, navOrder: nextOrder }],
      `Promoted "${draggedPage.title}" to top level`,
    )
  }

  const draggedIsNested = useMemo(() => {
    if (!draggedId) return false
    const p = pages.find((x) => String(x.id) === draggedId)
    return Boolean(p && normalizeParentId(p.parent))
  }, [draggedId, pages])

  const renderNode = (node: PageTreeNode, siblingIndex: number, siblingCount: number) => {
    const idStr = String(node.id)
    const isCollapsed = collapsed.has(idStr)
    const hasChildren = node.children.length > 0
    const isDragging = draggedId === idStr
    const activeDrop = dragTarget?.id === idStr ? dragTarget.zone : null
    const accessKey = node.access || 'public'
    const accessMeta = ACCESS_META[accessKey] || ACCESS_META.public
    const isEditingLabel = editingLabelId === idStr
    const viewHref = node.slug === 'home' ? (prefix || '/') : `${prefix}/${node.slug}`

    return (
      <div key={idStr} className="select-none">
        <div
          draggable
          onDragStart={(e) => handleDragStart(e, idStr)}
          onDragEnd={handleDragEnd}
          onDragOver={(e) => handleRowDragOver(e, idStr)}
          onDrop={(e) => handleRowDrop(e, node)}
          style={{ marginLeft: node.depth > 0 ? `${Math.min(node.depth, 4) * 24}px` : undefined }}
          className={[
            'group relative flex flex-wrap items-center gap-2.5 rounded-lg border bg-card px-3 py-2.5 transition-all',
            isDragging ? 'opacity-40 border-dashed border-primary' : 'border-border hover:border-primary/40',
            activeDrop === 'inside' ? 'ring-2 ring-primary bg-primary/5 border-primary' : '',
            node.depth > 0 ? 'border-l-2 border-l-primary/40' : '',
          ].join(' ')}
        >
          {/* Drop position indicator lines */}
          {activeDrop === 'before' && (
            <div className="pointer-events-none absolute -top-1 left-2 right-2 h-0.5 rounded-full bg-primary" />
          )}
          {activeDrop === 'after' && (
            <div className="pointer-events-none absolute -bottom-1 left-2 right-2 h-0.5 rounded-full bg-primary" />
          )}

          {/* Drag Handle */}
          <span
            title="Drag to reorder or drop onto another page to nest"
            className="cursor-grab active:cursor-grabbing text-muted-foreground/60 hover:text-foreground px-0.5 text-sm leading-none"
            aria-label="Drag handle"
          >
            ⋮⋮
          </span>

          {/* Collapse / Expand Chevron */}
          {hasChildren ? (
            <button
              type="button"
              onClick={() => toggleCollapse(idStr)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded hover:bg-muted text-xs text-muted-foreground"
              title={isCollapsed ? 'Expand child pages' : 'Collapse child pages'}
            >
              {isCollapsed ? '▸' : '▾'}
            </button>
          ) : (
            <span className="h-6 w-6 shrink-0 flex items-center justify-center text-[10px] text-muted-foreground/40">
              {node.depth > 0 ? '└' : '•'}
            </span>
          )}

          {/* Page Icon */}
          <span className="text-base shrink-0" aria-hidden="true">
            {node.slug === 'home' ? '🏠' : hasChildren ? '📁' : '📄'}
          </span>

          {/* Title, Slug & Optional NavLabel Inline Edit */}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-foreground">
                {node.title || 'Untitled'}
              </span>
              <span
                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${STATUS_BADGE[node._status] || 'bg-muted text-muted-foreground'}`}
              >
                {node._status}
              </span>
              {hasChildren && (
                <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                  {node.children.length} child{node.children.length !== 1 ? 'ren' : ''}
                </span>
              )}
              {typeof node.navOrder === 'number' && (
                <span
                  title="Menu sort order (lower appears first)"
                  className="shrink-0 rounded bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                >
                  #{node.navOrder}
                </span>
              )}
            </div>

            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="font-mono text-[11px]">/{node.slug}</span>
              {isEditingLabel ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    handleSaveLabel(node)
                  }}
                  className="inline-flex items-center gap-1"
                >
                  <input
                    type="text"
                    value={labelDraft}
                    onChange={(e) => setLabelDraft(e.target.value)}
                    placeholder="Menu label override…"
                    autoFocus
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setEditingLabelId(null)
                    }}
                    className="h-5 w-36 rounded border border-primary bg-background px-1.5 text-[11px] text-foreground focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-medium text-primary-foreground"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingLabelId(null)}
                    className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground"
                  >
                    Cancel
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setEditingLabelId(idStr)
                    setLabelDraft(node.navLabel || '')
                  }}
                  className="text-[11px] text-muted-foreground/80 hover:text-foreground underline-offset-2 hover:underline"
                  title="Edit custom menu label"
                >
                  {node.navLabel ? `Menu: "${node.navLabel}" ✎` : '+ Menu label'}
                </button>
              )}
            </div>
          </div>

          {/* Inline Controls: In-Nav Toggle, Access Switcher, Reorder, Actions */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {/* 1-Click Show In Nav Toggle */}
            <button
              type="button"
              onClick={() => handleToggleNav(node)}
              disabled={saving}
              title={node.showInNav ? 'Visible in site menu (click to hide)' : 'Hidden from site menu (click to show)'}
              className={[
                'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                node.showInNav
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20'
                  : 'border-border bg-muted/50 text-muted-foreground hover:bg-muted',
              ].join(' ')}
            >
              {node.showInNav ? '● In Menu' : '○ Hidden'}
            </button>

            {/* Inline Access Selector */}
            <select
              aria-label={`Access level for ${node.title}`}
              value={accessKey}
              disabled={saving}
              onChange={(e) => handleAccessChange(node, e.target.value)}
              className={`rounded-md border px-2 py-1 text-[11px] font-medium focus:outline-none focus:ring-1 focus:ring-primary cursor-pointer ${accessMeta.badgeClass}`}
            >
              <option value="public" className="bg-background text-foreground">
                Public
              </option>
              <option value="authenticated" className="bg-background text-foreground">
                Signed-in
              </option>
              <option value="members" className="bg-background text-foreground">
                Members
              </option>
              <option value="good_standing" className="bg-background text-foreground">
                Good Standing
              </option>
            </select>

            {/* Keyboard / TrackPoint Reorder & Promote */}
            <div className="inline-flex items-center rounded-md border border-border bg-background overflow-hidden">
              <button
                type="button"
                disabled={saving || siblingIndex === 0}
                onClick={() => handleNudge(node, 'up')}
                title="Move up in menu"
                className="px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
              >
                ↑
              </button>
              <button
                type="button"
                disabled={saving || siblingIndex === siblingCount - 1}
                onClick={() => handleNudge(node, 'down')}
                title="Move down in menu"
                className="border-l border-border px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30"
              >
                ↓
              </button>
              {node.depth > 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handlePromoteToRoot(node)}
                  title="Promote to top-level page"
                  className="border-l border-border px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  ↖
                </button>
              )}
            </div>

            {/* + Child, View, Edit Links */}
            <Link
              href={`/admin/collections/pages/create?parent=${node.id}&returnTo=/dashboard/pages&returnLabel=Pages`}
              title={`Create a new child page under ${node.title}`}
              className="rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              + Child
            </Link>
            {node._status === 'published' && node.slug && (
              <Link
                href={viewHref}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted"
              >
                View ↗
              </Link>
            )}
            <Link
              href={`/admin/collections/pages/${node.id}?returnTo=/dashboard/pages&returnLabel=Pages`}
              className="rounded-md bg-primary/10 border border-primary/25 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary/20"
            >
              Edit
            </Link>
          </div>
        </div>

        {/* Recursive children */}
        {hasChildren && !isCollapsed && (
          <div className="mt-1.5 space-y-1.5">
            {node.children.map((child, idx) => renderNode(child, idx, node.children.length))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Live Navigation Menu Preview Strip */}
      <div className="rounded-lg border border-border bg-muted/20 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Live Menu Preview
            </span>
            <span className="text-[11px] text-muted-foreground">
              ({stats.inNav}/{stats.total} in menu · {stats.nested} nested · {stats.gated} gated)
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            {saving && <span className="text-primary animate-pulse font-medium">Saving…</span>}
            {toast && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  toast.kind === 'ok'
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-destructive/15 text-destructive'
                }`}
              >
                {toast.text}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground">
            🏠 Home
          </span>
          {menuPreview.length === 0 ? (
            <span className="text-xs text-muted-foreground italic px-2">
              No published pages currently marked &quot;In Menu&quot;.
            </span>
          ) : (
            menuPreview.slice(0, 10).map((item) => (
              <span
                key={String(item.id)}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground"
              >
                {item.navLabel || item.title}
                {item.children.length > 0 && (
                  <span className="text-[10px] text-muted-foreground">▾ ({item.children.length})</span>
                )}
                {(item.access || 'public') !== 'public' && (
                  <span className="rounded bg-amber-500/15 px-1 text-[9px] font-semibold text-amber-600 dark:text-amber-400">
                    Members
                  </span>
                )}
              </span>
            ))
          )}
          {menuPreview.length > 10 && (
            <span className="text-xs text-muted-foreground">+{menuPreview.length - 10} more</span>
          )}
        </div>
      </div>

      {/* Filter & Tree Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'all', label: `All (${pages.length})` },
              { key: 'published', label: 'Published' },
              { key: 'draft', label: 'Drafts' },
              { key: 'in_nav', label: 'In Menu' },
              { key: 'gated', label: 'Gated' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilterMode(tab.key)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                filterMode === tab.key
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter tree…"
            className="h-8 w-44 rounded-md border border-border bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          <button
            type="button"
            onClick={expandAll}
            className="rounded-md border border-border bg-background px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            Expand All
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="rounded-md border border-border bg-background px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            Collapse
          </button>
        </div>
      </div>

      {/* Root Drop Zone when dragging a nested child */}
      {draggedIsNested && (
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setRootDropActive(true)
          }}
          onDragLeave={() => setRootDropActive(false)}
          onDrop={handleRootDrop}
          className={`rounded-lg border-2 border-dashed p-3 text-center text-xs font-medium transition-colors ${
            rootDropActive
              ? 'border-primary bg-primary/10 text-primary'
              : 'border-border bg-muted/20 text-muted-foreground'
          }`}
        >
          ↖ Drop here to promote page back to top level
        </div>
      )}

      {/* Drag Hint */}
      <p className="text-[11px] text-muted-foreground">
        Tip: Drag any row onto the <strong>top/bottom edge</strong> of a sibling to reorder, or onto the{' '}
        <strong>center</strong> of another page to nest it as a dropdown child. URLs stay flat (<code>/slug</code>).
      </p>

      {/* Tree Canvas */}
      {tree.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/10 p-10 text-center">
          <p className="text-sm font-medium text-foreground">No pages match this filter</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Clear your search or switch filter pills to see all {fullTree.length} top-level branches.
          </p>
        </div>
      ) : (
        <div className="space-y-1.5">
          {tree.map((node, idx) => renderNode(node, idx, tree.length))}
        </div>
      )}
    </div>
  )
}
