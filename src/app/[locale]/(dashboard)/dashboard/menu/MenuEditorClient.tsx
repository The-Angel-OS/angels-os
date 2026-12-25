'use client'

import React, { useCallback, useMemo, useState } from 'react'
import Link from 'next/link'
import {moveBranch,branchPatches,type DropPosition} from '@/utilities/menuMove'
import type {Shortcut} from '@/utilities/menuTargets'
import {
  buildPageTree,
  flattenPageTree,
  wouldCreateCycle,
  type PageTreeItem,
} from '@/utilities/pageTree'
import { applyNavOrder, partitionNavItems } from '@/utilities/navPartition'

export interface MenuSectionItem {
  url: string
  label: string
  icon: string
  count?: number
  countLabel?: string
  alwaysAvailable?: boolean
  hint: string
}

export interface RecentPostItem {
  id: string | number
  title: string
  slug: string
  _status: string
  updatedAt: string
}

export interface MenuNavOverrides {
  discovery?: {enabled:boolean;heading:string;topics:string}
  shortcuts?: string[]
  hidden: string[]
  pinned: string[]
  demoted?: string[]
  order?: string[]
  maxInline?: number
  hideMore?: boolean
}

interface Props {
  targets?:Shortcut[]
  initialPages: PageTreeItem[]
  initialPosts: RecentPostItem[]
  dailyDefault?:boolean
  initialOverrides: MenuNavOverrides
  sections: MenuSectionItem[]
  prefix: string
  siteName: string
}

const DEFAULT_MAX_INLINE = 5

const ACCESS_OPTIONS = [
  { value: 'public', label: 'Public' },
  { value: 'members', label: 'Members' },
  { value: 'tier', label: 'Paid Tier' },
  { value: 'admin', label: 'Admin Only' },
]

function slugifyClient(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

export function MenuEditorClient({
  targets=[],
  initialPages,
  initialPosts,
  dailyDefault=false,
  initialOverrides,
  sections: initialSections,
  prefix,
  siteName,
}: Props) {
  const [undo,setUndo]=useState<PageTreeItem[]>()
  const [over,setOver]=useState('')
  const [shortcut,pick]=useState('')
  const [pages, setPages] = useState<PageTreeItem[]>(initialPages)
  const [posts, setPosts] = useState<RecentPostItem[]>(initialPosts)
  const [sections, setSections] = useState<MenuSectionItem[]>(initialSections)
  const [choice, setChoice]=useState(initialOverrides.discovery ?? {enabled:dailyDefault,heading:'',topics:''})
  const [overrides, setOverrides] = useState<MenuNavOverrides>(initialOverrides)

  const [saving, setSaving] = useState(false)
  const [searchFilter, setSearchFilter] = useState('')
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null)
  const [labelDraft, setLabelDraft] = useState('')
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  // Quick-add drawers
  const [addMode, setAddMode] = useState<'none' | 'page' | 'post'>('none')
  const [newTitle, setNewTitle] = useState('')
  const [newSlug, setNewSlug] = useState('')
  const [slugTouched, setSlugTouched] = useState(false)
  const [newParent, setNewParent] = useState('')
  const [newAccess, setNewAccess] = useState('public')
  const [newStatus, setNewStatus] = useState<'published' | 'draft'>('published')
  const [newSummary, setNewSummary] = useState('')
  const [newShowInNav, setNewShowInNav] = useState(true)
  const [pinPostInMenu, setPinPostInMenu] = useState(false)
  const [creating, setCreating] = useState(false)

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text })
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev))
    }, 3500)
  }, [])

  const resetAddForm = () => {
    setNewTitle('')
    setNewSlug('')
    setSlugTouched(false)
    setNewParent('')
    setNewAccess('public')
    setNewStatus('published')
    setNewSummary('')
    setNewShowInNav(true)
    setPinPostInMenu(false)
  }

  // Flat hierarchical tree for the Oqtane Menu table
  const flatTree = useMemo(() => {
    const roots = buildPageTree(pages)
    const flat = flattenPageTree(roots)
    const q = searchFilter.trim().toLowerCase()
    if (!q) return flat
    return flat.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        n.slug.toLowerCase().includes(q) ||
        (n.navLabel && n.navLabel.toLowerCase().includes(q)),
    )
  }, [pages, searchFilter])

  const hiddenSet = useMemo(() => new Set(overrides.hidden), [overrides.hidden])
  const pinnedSet = useMemo(() => new Set(overrides.pinned), [overrides.pinned])
  const demotedSet = useMemo(() => new Set(overrides.demoted ?? []), [overrides.demoted])

  const orderedSections = useMemo(() => {
    const wrapped = sections.map((s) => ({ ...s, link: { url: s.url } }))
    return applyNavOrder(wrapped, overrides.order)
  }, [sections, overrides.order])

  // Live Top Bar + More Preview
  const [movingLink,setMovingLink]=useState<string | null>(null)
  const {navPreview,visibleLinks} = useMemo(() => {
    const topPages = pages
      .filter((p) => p._status === 'published' && p.showInNav && !p.parent)
      .sort((a, b) => (a.navOrder ?? 999) - (b.navOrder ?? 999))
      .map((p) => ({
        url: p.slug === 'home' ? '/' : `/${p.slug}`,
        label: p.navLabel || p.title,
        kind: 'page' as const,
      }))

    const seen = new Set(topPages.map((p) => p.url))
    const combined: Array<{ url: string; label: string; kind: 'page' | 'section'; link: { url: string } }> = [
      ...topPages.map((p) => ({ ...p, link: { url: p.url } })),
    ]
    for (const s of orderedSections) {
      if (!seen.has(s.url) && (s.alwaysAvailable || (s.count ?? 0) > 0 || pinnedSet.has(s.url))) {
        seen.add(s.url)
        combined.push({ url: s.url, label: s.label, kind: 'section', link: { url: s.url } })
      }
    }

    for(const key of overrides.shortcuts??[]){
      const target=targets.find(x=>x.key===key)
      if(target&&!seen.has(target.url))combined.push({url:target.url,label:target.label,kind:'section',link:{url:target.url}})
    }
    const visible = applyNavOrder(
      combined.filter((i) => !hiddenSet.has(i.url)),
      overrides.order,
    )
    const forcePrimaryUrls = visible.filter((i) => pinnedSet.has(i.url) && !demotedSet.has(i.url)).map((i) => i.url)
    const forceOverflowUrls = visible.filter((i) => demotedSet.has(i.url)).map((i) => i.url)
    const demoteUrls = ['/federation/discover']

    return {visibleLinks:visible,navPreview:partitionNavItems(visible, {
      maxInline: overrides.maxInline ?? DEFAULT_MAX_INLINE,
      forcePrimaryUrls,
      forceOverflowUrls,
      demoteUrls,
    })}
  }, [pages, orderedSections, hiddenSet, pinnedSet, demotedSet, overrides.order, overrides.maxInline, overrides.shortcuts, targets])

  // Persist nav overrides
  const persistOverrides = useCallback(
    async (next: MenuNavOverrides, message: string) => {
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
        if (json?.overrides) setOverrides(json.overrides as MenuNavOverrides)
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

  // Persist page-tree patch(es)
  const persistPageUpdates = useCallback(
    async (
      updates: Array<{
        id: string | number
        parent?: string | number | null
        navOrder?: number | null
        showInNav?: boolean
        navLabel?: string | null
        access?: string
      }>,
      nextPages: PageTreeItem[],
      message: string,
    ) => {
      const snapshot = pages
      setUndo(undefined)
      setPages(nextPages)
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
          showToast('err', json?.message || `Update failed (HTTP ${res.status})`)
          return
        }
        if(message==='Moved page')setUndo(snapshot)
        showToast('ok', message)
      } catch (err) {
        setPages(snapshot)
        showToast('err', err instanceof Error ? err.message : 'Network error')
      } finally {
        setSaving(false)
      }
    },
    [pages, showToast],
  )

  function dropAt(e:React.DragEvent):DropPosition{
    const rect=e.currentTarget.getBoundingClientRect()
    const y=(e.clientY-rect.top)/rect.height
    return y<.28?'before':y>.72?'after':'inside'
  }
  function applyMove(id:string,to:string,position:DropPosition){
    const next=moveBranch(pages,id,to,position)
    if(!next||saving)return showToast('err','Choose a page outside this branch.')
    const updates=branchPatches(pages,next)
    if(updates.length)void persistPageUpdates(updates,next,'Moved page')
  }
  // Move a page Up or Down among its siblings (DNN / Oqtane classic)
  const movePageSibling = useCallback(
    (pageId: string | number, direction: -1 | 1) => {
      const target = pages.find((p) => String(p.id) === String(pageId))
      if (!target) return
      const siblings = pages
        .filter((p) => String(p.parent ?? '') === String(target.parent ?? ''))
        .sort((a, b) => (a.navOrder ?? 9999) - (b.navOrder ?? 9999) || a.title.localeCompare(b.title))
      const idx = siblings.findIndex((s) => String(s.id) === String(pageId))
      const swapIdx = idx + direction
      if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return

      const reordered = [...siblings]
      const [moved] = reordered.splice(idx, 1)
      reordered.splice(swapIdx, 0, moved)

      const orderById = new Map<string, number>()
      const updates: Array<{ id: string | number; navOrder: number }> = []
      reordered.forEach((item, i) => {
        const nextOrder = (i + 1) * 10
        orderById.set(String(item.id), nextOrder)
        updates.push({ id: item.id, navOrder: nextOrder })
      })

      const nextPages = pages.map((p) =>
        orderById.has(String(p.id)) ? { ...p, navOrder: orderById.get(String(p.id))! } : p,
      )
      void persistPageUpdates(updates, nextPages, `Moved "${target.navLabel || target.title}" ${direction < 0 ? 'up' : 'down'}`)
    },
    [pages, persistPageUpdates],
  )

  // Change page parent dropdown (nest under parent or promote to top-level)
  const changePageParent = useCallback(
    (pageId: string | number, rawParentId: string) => {
      const target = pages.find((p) => String(p.id) === String(pageId))
      if (!target) return
      const nextParent = rawParentId === '' ? null : rawParentId
      if (nextParent !== null) {
        const graph = pages.map((p) => ({ id: p.id, parent: p.parent }))
        if (wouldCreateCycle(graph, pageId, nextParent)) {
          showToast('err', 'Cannot nest a page under itself or its own descendant.')
          return
        }
      }
      const nextPages = pages.map((p) =>
        String(p.id) === String(pageId) ? { ...p, parent: nextParent } : p,
      )
      const parentDoc = nextParent ? pages.find((p) => String(p.id) === String(nextParent)) : null
      void persistPageUpdates(
        [{ id: pageId, parent: nextParent }],
        nextPages,
        parentDoc
          ? `Nested "${target.navLabel || target.title}" under ${parentDoc.navLabel || parentDoc.title}`
          : `Moved "${target.navLabel || target.title}" to top-level navigation`,
      )
    },
    [pages, persistPageUpdates, showToast],
  )

  // Set placement for any URL: inline (pinned), more (demoted), or hidden
  const setUrlPlacement = useCallback(
    (url: string, label: string, mode: 'auto' | 'pin' | 'more' | 'hide') => {
      const nextHidden = new Set(overrides.hidden)
      const nextPinned = new Set(overrides.pinned)
      const nextDemoted = new Set(overrides.demoted ?? [])

      nextHidden.delete(url)
      nextPinned.delete(url)
      nextDemoted.delete(url)

      let msg = `Set ${label} to Auto`
      if (mode === 'pin') {
        nextPinned.add(url)
        msg = `Pinned ${label} to top bar`
      } else if (mode === 'more') {
        nextDemoted.add(url)
        msg = `Moved ${label} into More ▾ dropdown`
      } else if (mode === 'hide') {
        nextHidden.add(url)
        msg = `Hidden ${label} from header menu`
      }

      void persistOverrides(
        {
          ...overrides,
          hidden: Array.from(nextHidden),
          pinned: Array.from(nextPinned),
          demoted: Array.from(nextDemoted),
        },
        msg,
      )
    },
    [overrides, persistOverrides],
  )

  // Reorder derived sections up/down
  const moveSection = useCallback(
    (index: number, direction: -1 | 1) => {
      const target = index + direction
      if (target < 0 || target >= orderedSections.length) return
      const nextOrder = orderedSections.map((s) => s.url)
      const [moved] = nextOrder.splice(index, 1)
      nextOrder.splice(target, 0, moved)
      void persistOverrides({ ...overrides, order: nextOrder }, `Reordered ${orderedSections[index].label}`)
    },
    [orderedSections, overrides, persistOverrides],
  )

  // Quick-create Page or Post right inside Menu Editor
  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newTitle.trim() || creating) return
    setUndo(undefined)
    setCreating(true)
    try {
      const res = await fetch('/api/page-tree-ops/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: addMode === 'post' ? 'post' : 'page',
          title: newTitle.trim(),
          slug: newSlug.trim() || undefined,
          parent: addMode === 'page' && newParent ? newParent : null,
          access: newAccess,
          status: newStatus,
          showInNav: newShowInNav,
          summary: newSummary.trim() || undefined,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        showToast('err', json?.message || `Create failed (HTTP ${res.status})`)
        return
      }

      if (addMode === 'page' && json?.doc) {
        setPages((prev) => [...prev, json.doc as PageTreeItem])
        showToast('ok', `Created page "${json.doc.title}" (/${json.doc.slug})`)
      } else if (addMode === 'post' && json?.doc) {
        setPosts((prev) => [json.doc as RecentPostItem, ...prev])
        setSections((prev) =>
          prev.map((s) =>
            s.url === '/posts'
              ? { ...s, count: (s.count ?? 0) + 1, countLabel: `${(s.count ?? 0) + 1} posts` }
              : s,
          ),
        )
        if (pinPostInMenu && json.doc.url) {
          await persistOverrides(
            {
              ...overrides,
              pinned: Array.from(new Set([...overrides.pinned, String(json.doc.url)])),
            },
            `Created post "${json.doc.title}" & pinned to menu`,
          )
        } else {
          showToast('ok', `Created post "${json.doc.title}" (${json.doc.url})`)
        }
      }

      resetAddForm()
      setAddMode('none')
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Network error')
    } finally {
      setCreating(false)
    }
  }

  function placeLink(from:string,to:string){
    if(saving||from===to)return
    const urls=Array.from(new Set(visibleLinks.map(i=>i.url)))
    const start=urls.indexOf(from),end=urls.indexOf(to)
    if(start<0||end<0)return
    urls.splice(start,1)
    urls.splice(end,0,from)
    void persistOverrides({...overrides,order:[...urls,...(overrides.order||[]).filter(x=>!urls.includes(x))]},'Header order saved')
  }
  return (
    <div className="space-y-6">
      <details className="rounded-xl border p-4 mb-4">
        <summary className="cursor-pointer font-semibold">Daily story picks · {overrides.discovery?(overrides.discovery.enabled?'On':'Off'):'Portal default'}</summary>
        <p className="text-sm my-2">Show up to three public stories on home and article pages. Clearwater Cruisin defaults to on. Other portals start off.</p>
        <div className="grid gap-3">
          <label><input type="checkbox" checked={choice.enabled} onChange={e=>setChoice({...choice,enabled:e.target.checked})}/> Enable daily picks</label>
          <label>Heading <input className="border rounded p-2 bg-transparent" maxLength={80} value={choice.heading} onChange={e=>setChoice({...choice,heading:e.target.value})}/></label>
          <label>Topics in titles (up to four, comma separated) <input className="border rounded p-2 bg-transparent" maxLength={80} value={choice.topics} onChange={e=>setChoice({...choice,topics:e.target.value})}/></label>
          <button type="button" disabled={saving} className="underline justify-self-start" onClick={()=>void persistOverrides({...overrides,discovery:choice},'Daily picks saved')}>Save daily picks</button>
        </div>
      </details>
      <details className="rounded-xl border p-4">
        <summary className="cursor-pointer font-semibold">Arrange the live menu · {visibleLinks.length} links</summary>
        <p className="my-3 text-sm">Drag to a position or use the arrows. Changes save immediately. Pinned links and More placement still take priority. Manage child pages below.</p>
        {visibleLinks.map((item,i,all)=><div key={item.url} className="flex items-center gap-3 border-t py-2" draggable={!saving}
          onDragStart={e=>{e.dataTransfer.setData('text/plain',item.url);setMovingLink(item.url)}} onDragEnd={()=>setMovingLink(null)}
          onDragOver={e=>{if(movingLink)e.preventDefault()}} onDrop={e=>{e.preventDefault();if(movingLink)placeLink(movingLink,item.url);setMovingLink(null)}}>
          <span className="cursor-grab">⠿ {i+1}</span><span className="flex-1 break-all">{item.label} <small className="text-muted-foreground">{item.url}</small></span>
          <button aria-label={'Move '+item.label+' up'} className="p-2" disabled={saving||!i} onClick={()=>placeLink(item.url,all[i-1].url)}>↑</button>
          <button aria-label={'Move '+item.label+' down'} className="p-2" disabled={saving||i===all.length-1} onClick={()=>placeLink(item.url,all[i+1].url)}>↓</button>
        </div>)}
      </details>
      <section className="rounded-xl border border-border p-4 space-y-3">
        <h2 className="font-semibold">Menu shortcuts</h2>
        <p className="text-sm">Pages live in the tree below. Link a recent public post, event or product directly from the menu. Adding or removing links changes the live menu only.</p>
        <select className="w-full bg-background border p-2 rounded" aria-label="Content to link" value={shortcut} onChange={e=>pick(e.target.value)}>
        <option value="">Choose a published item…</option>{targets.map(t=><option key={t.key} value={t.key}>{t.kind} · {t.label}</option>)}</select>
        <button type="button" className="underline disabled:opacity-40" disabled={saving||!shortcut||overrides.shortcuts?.includes(shortcut)||(overrides.shortcuts?.length??0)>=12}
          onClick={()=>void persistOverrides({...overrides,shortcuts:[...(overrides.shortcuts??[]),shortcut]},'Added menu shortcut')}>Add to live menu</button>
        {overrides.shortcuts?.map((k,i,all)=><div key={k} className="flex gap-3"><span>{targets.find(t=>t.key===k)?.label??k}</span>
        <button disabled={saving||!i} onClick={()=>{const list=all.slice();list.splice(i-1,0,...list.splice(i,1));void persistOverrides({...overrides,shortcuts:list},'Shortcut moved')}}>↑</button>
        <button disabled={saving} onClick={()=>void persistOverrides({...overrides,shortcuts:all.filter(x=>x!==k)},'Shortcut removed')}>Remove link</button></div>)}
      </section>
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Menu Editor</h1>
          <p className="text-sm text-muted-foreground">
            Manage {siteName}&apos;s navigation hierarchy, dropdown nesting, More menu, and quick-add pages or posts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              resetAddForm()
              setAddMode((m) => (m === 'page' ? 'none' : 'page'))
            }}
            className="rounded-md bg-primary px-3.5 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            + Add Page
          </button>
          <button
            type="button"
            onClick={() => {
              resetAddForm()
              setAddMode((m) => (m === 'post' ? 'none' : 'post'))
            }}
            className="rounded-md border border-border bg-card px-3.5 py-2 text-sm font-medium hover:bg-muted"
          >
            + Add Post
          </button>
          <Link
            href={`${prefix}/dashboard/pages`}
            className="rounded-md border border-border px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            All Pages →
          </Link>
        </div>
      </div>

      {/* Live Toast */}
      {toast && (
        <div
          className={`rounded-md border px-3.5 py-2 text-xs font-medium ${
            toast.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Quick-Add Drawer (Page or Post) */}
      {addMode !== 'none' && (
        <form data-child-page=""
          onSubmit={handleQuickCreate}
          className="rounded-lg border border-primary/30 bg-card p-5 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">
              {addMode === 'page' ? 'Add New Page to Menu' : 'Add New Post'}
            </h2>
            <button
              type="button"
              onClick={() => setAddMode('none')}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              ✕ Close
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium">Title *</label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => {
                  const val = e.target.value
                  setNewTitle(val)
                  if (!slugTouched) setNewSlug(slugifyClient(val))
                }}
                placeholder={addMode === 'page' ? 'e.g. About Us' : 'e.g. December Community Update'}
                className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">URL Slug</label>
              <input
                type="text"
                value={newSlug}
                onChange={(e) => {
                  setSlugTouched(true)
                  setNewSlug(e.target.value)
                }}
                placeholder="auto-generated"
                className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm font-mono"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium">Status</label>
              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as 'published' | 'draft')}
                className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm"
              >
                <option value="published">Published (Live)</option>
                <option value="draft">Draft</option>
              </select>
            </div>

            {addMode === 'page' && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium">Parent Menu Item</label>
                  <select
                    value={newParent}
                    onChange={(e) => setNewParent(e.target.value)}
                    className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm"
                  >
                    <option value="">Top-Level Menu Item</option>
                    {pages.map((p) => (
                      <option key={String(p.id)} value={String(p.id)}>
                        Under: {p.navLabel || p.title} (/{p.slug})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium">Access Level</label>
                  <select
                    value={newAccess}
                    onChange={(e) => setNewAccess(e.target.value)}
                    className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm"
                  >
                    {ACCESS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end pb-1.5">
                  <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newShowInNav}
                      onChange={(e) => setNewShowInNav(e.target.checked)}
                    />
                    Show in header navigation
                  </label>
                </div>
              </>
            )}

            {addMode === 'post' && (
              <div className="sm:col-span-2 flex items-end pb-1.5">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pinPostInMenu}
                    onChange={(e) => setPinPostInMenu(e.target.checked)}
                  />
                  Also pin this post directly in the top header bar
                </label>
              </div>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium">Opening Summary / Intro Paragraph (optional)</label>
            <textarea
              rows={2}
              value={newSummary}
              onChange={(e) => setNewSummary(e.target.value)}
              placeholder="Optional starter paragraph — you can expand this later in the full editor or with LEO."
              className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm"
            />
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddMode('none')}
              className="rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-md bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {creating ? 'Creating…' : addMode === 'page' ? 'Create Page' : 'Create Post'}
            </button>
          </div>
        </form>
      )}

      {/* Live Desktop + Mobile Menu Preview Strip */}
      <div className="rounded-lg border border-border bg-card p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Live Header Bar Preview {saving && '· Saving…'}
          </span>
          <span className="text-[11px] text-muted-foreground">
            Mobile menu always pins <strong>Home</strong> first and turns collections into searchable mega-menus.
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs">
          {navPreview.primary.map((item) => (
            <span
              key={item.url}
              className="rounded bg-primary/10 px-2.5 py-1 font-medium text-foreground"
            >
              {item.label}
            </span>
          ))}
          {!overrides.hideMore && navPreview.overflow.length > 0 && (
            <span className="rounded border border-dashed border-border px-2.5 py-1 text-muted-foreground">
              More ▾ ({navPreview.overflow.map((o) => o.label).join(', ')})
            </span>
          )}
        </div>
      </div>

      {/* Main 2-Column DNN / Oqtane Layout */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_390px] items-start">
        {/* Page hierarchy */}
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
            <div>
              <h2 className="text-sm font-semibold">Pages & Dropdown Hierarchy ({pages.length})</h2>
              <p className="text-xs text-muted-foreground">
                Drag to the top, center or bottom of a row to move before, inside or after it. Use ↑/↓ and Parent on touch or keyboard.
              </p>
            </div>
            <input
              type="search"
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Filter pages…"
              className="rounded-md border border-border bg-background px-2.5 py-1 text-xs w-44"
            />
          </div>

          <div className="px-4 py-2 text-sm" aria-live="polite">
          {over}
          {undo&&<button type="button" className="underline" disabled={saving} onClick={()=>void persistPageUpdates(branchPatches(pages,undo),undo,'Move undone')}>Undo last drag</button>}
          </div>
          {flatTree.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No pages match your filter. Click <strong>+ Add Page</strong> above to create one.
            </div>
          ) : (
            <div className="divide-y divide-border">
              {flatTree.map((node) => {
                const url = node.slug === 'home' ? '/' : `/${node.slug}`
                const isHome = node.slug === 'home'
                const isPinned = pinnedSet.has(url)
                const isDemoted = demotedSet.has(url)
                const isHidden = hiddenSet.has(url) || !node.showInNav
                const placement: 'pin' | 'more' | 'hide' | 'auto' = isHidden
                  ? 'hide'
                  : isDemoted
                    ? 'more'
                    : isPinned
                      ? 'pin'
                      : 'auto'

                return (
                  <div
                    key={String(node.id)}
                    onDragOver={e=>{e.preventDefault();setOver('Move '+dropAt(e)+' '+node.title)}}
                    onDrop={e=>{e.preventDefault();setOver('');applyMove(e.dataTransfer.getData('application/x-angel-page'),String(node.id),dropAt(e))}}
                    className="flex flex-wrap items-center gap-2 px-4 py-2.5 hover:bg-muted/30 transition-colors"
                    style={{ paddingLeft: `${16 + node.depth * 24}px` }}
                  >
                    <span draggable={!saving} title="Drag page" className="cursor-grab p-2" onDragEnd={()=>setOver('')} onDragStart={e=>e.dataTransfer.setData('application/x-angel-page',String(node.id))}>⠿</span>
                    <button type="button" disabled={saving} className="text-xs underline" onClick={()=>{resetAddForm();setNewParent(String(node.id));setNewStatus('draft');setAddMode('page');requestAnimationFrame(()=>document.querySelector<HTMLFormElement>('form[data-child-page]')?.scrollIntoView({block:'center'}))}}>+ Child</button>
                    {/* Reorder Up/Down */}
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        title="Move Up"
                        onClick={() => movePageSibling(node.id, -1)}
                        className="rounded border border-border px-1.5 py-0.5 text-[11px] hover:bg-muted"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        title="Move Down"
                        onClick={() => movePageSibling(node.id, 1)}
                        className="rounded border border-border px-1.5 py-0.5 text-[11px] hover:bg-muted"
                      >
                        ↓
                      </button>
                    </div>

                    {/* Title & Nav Label */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {node.depth > 0 && <span className="text-xs text-muted-foreground">↳</span>}
                        {editingLabelId === String(node.id) ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault()
                              const trimmed = labelDraft.trim() || null
                              const nextPages = pages.map((p) =>
                                String(p.id) === String(node.id) ? { ...p, navLabel: trimmed } : p,
                              )
                              setEditingLabelId(null)
                              void persistPageUpdates(
                                [{ id: node.id, navLabel: trimmed }],
                                nextPages,
                                `Updated nav label for ${node.title}`,
                              )
                            }}
                            className="flex items-center gap-1"
                          >
                            <input
                              type="text"
                              value={labelDraft}
                              onChange={(e) => setLabelDraft(e.target.value)}
                              autoFocus
                              className="rounded border border-primary bg-background px-1.5 py-0.5 text-xs w-36"
                            />
                            <button type="submit" className="text-[11px] text-primary font-medium">
                              Save
                            </button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingLabelId(String(node.id))
                              setLabelDraft(node.navLabel || node.title)
                            }}
                            title="Click to rename menu label"
                            className="truncate text-sm font-medium hover:text-primary text-left"
                          >
                            {node.navLabel || node.title}
                          </button>
                        )}
                        <span className="text-[11px] font-mono text-muted-foreground hidden sm:inline">
                          {url}
                        </span>
                        {node._status !== 'published' && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400">
                            Draft
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Parent Dropdown */}
                    {!isHome && (
                      <select
                        aria-label={`Parent for ${node.title}`}
                        value={node.parent ? String(node.parent) : ''}
                        onChange={(e) => changePageParent(node.id, e.target.value)}
                        className="rounded border border-border bg-background px-2 py-1 text-[11px] max-w-[135px]"
                      >
                        <option value="">Top Level</option>
                        {pages
                          .filter((p) => String(p.id) !== String(node.id))
                          .map((p) => (
                            <option key={String(p.id)} value={String(p.id)}>
                              ↳ {p.navLabel || p.title}
                            </option>
                          ))}
                      </select>
                    )}

                    {/* Placement (Top Bar / More / Hidden) */}
                    {!isHome && !node.parent && (
                      <select
                        aria-label={`Menu placement for ${node.title}`}
                        value={placement}
                        onChange={(e) => {
                          const nextMode = e.target.value as 'auto' | 'pin' | 'more' | 'hide'
                          // Also sync page.showInNav if toggling hide
                          if (nextMode === 'hide' && node.showInNav) {
                            const nextPages = pages.map((p) =>
                              String(p.id) === String(node.id) ? { ...p, showInNav: false } : p,
                            )
                            void persistPageUpdates([{ id: node.id, showInNav: false }], nextPages, `Hid ${node.title}`)
                          } else if (nextMode !== 'hide' && !node.showInNav) {
                            const nextPages = pages.map((p) =>
                              String(p.id) === String(node.id) ? { ...p, showInNav: true } : p,
                            )
                            void persistPageUpdates([{ id: node.id, showInNav: true }], nextPages, `Showed ${node.title}`)
                          }
                          setUrlPlacement(url, node.navLabel || node.title, nextMode)
                        }}
                        className="rounded border border-border bg-background px-2 py-1 text-[11px]"
                      >
                        <option value="auto">Auto</option>
                        <option value="pin">📌 Top Bar</option>
                        <option value="more">▾ More Menu</option>
                        <option value="hide">🚫 Hidden</option>
                      </select>
                    )}

                    {/* Access Select */}
                    <select
                      aria-label={`Access for ${node.title}`}
                      value={node.access || 'public'}
                      onChange={(e) => {
                        const nextAccess = e.target.value
                        const nextPages = pages.map((p) =>
                          String(p.id) === String(node.id) ? { ...p, access: nextAccess } : p,
                        )
                        void persistPageUpdates(
                          [{ id: node.id, access: nextAccess }],
                          nextPages,
                          `Set ${node.title} access → ${nextAccess}`,
                        )
                      }}
                      className="rounded border border-border bg-background px-1.5 py-1 text-[11px]"
                    >
                      {ACCESS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>

                    {/* Edit / View */}
                    <div className="flex items-center gap-1.5 shrink-0 text-[11px]">
                      <Link
                        href={`/admin/collections/pages/${node.id}?returnTo=/dashboard/menu&returnLabel=Menu+Editor`}
                        className="text-primary hover:underline"
                      >
                        Edit
                      </Link>
                      <Link href={url} target="_blank" className="text-muted-foreground hover:text-foreground">
                        ↗
                      </Link>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* RIGHT: Collections / Derived Sections + Header Settings + Recent Posts */}
        <div className="space-y-6">
          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <div className="border-b border-border px-4 py-3">
              <h2 className="text-sm font-semibold">Collections & Built-in Sections</h2>
              <p className="text-xs text-muted-foreground">
                Control order and whether each section rides the Top Bar, sits in More ▾, or is hidden.
              </p>
            </div>

            <div className="divide-y divide-border">
              {orderedSections.map((sec, idx) => {
                const mode = hiddenSet.has(sec.url)
                  ? 'hide'
                  : demotedSet.has(sec.url)
                    ? 'more'
                    : pinnedSet.has(sec.url)
                      ? 'pin'
                      : 'auto'

                return (
                  <div key={sec.url} className="flex items-center justify-between gap-2 px-4 py-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="flex flex-col gap-0.5">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveSection(idx, -1)}
                          className="rounded border border-border px-1 text-[10px] leading-tight disabled:opacity-30 hover:bg-muted"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={idx === orderedSections.length - 1}
                          onClick={() => moveSection(idx, 1)}
                          className="rounded border border-border px-1 text-[10px] leading-tight disabled:opacity-30 hover:bg-muted"
                        >
                          ↓
                        </button>
                      </div>
                      <span className="text-base">{sec.icon}</span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold">{sec.label}</div>
                        <div className="truncate text-[11px] text-muted-foreground">
                          {sec.countLabel || sec.hint}
                        </div>
                      </div>
                    </div>

                    <select
                      aria-label={`Placement for ${sec.label}`}
                      value={mode}
                      onChange={(e) =>
                        setUrlPlacement(sec.url, sec.label, e.target.value as 'auto' | 'pin' | 'more' | 'hide')
                      }
                      className="rounded border border-border bg-background px-2 py-1 text-[11px]"
                    >
                      <option value="auto">Auto</option>
                      <option value="pin">📌 Top Bar</option>
                      <option value="more">▾ More</option>
                      <option value="hide">🚫 Hide</option>
                    </select>
                  </div>
                )
              })}
            </div>

            {/* Header Bar Settings */}
            <div className="border-t border-border bg-muted/20 px-4 py-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="max-inline-input" className="font-medium">
                  Max Top-Bar Items
                </label>
                <input
                  id="max-inline-input"
                  type="number"
                  min={0}
                  max={10}
                  value={overrides.maxInline ?? DEFAULT_MAX_INLINE}
                  onChange={(e) => {
                    const n = Math.max(0, Math.min(10, Number(e.target.value) || 0))
                    void persistOverrides({ ...overrides, maxInline: n }, `Max inline items set to ${n}`)
                  }}
                  className="w-16 rounded border border-border bg-background px-2 py-1 text-center text-xs"
                />
              </div>
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="font-medium">Hide &ldquo;More ▾&rdquo; Dropdown</span>
                <input
                  type="checkbox"
                  checked={Boolean(overrides.hideMore)}
                  onChange={(e) =>
                    void persistOverrides(
                      { ...overrides, hideMore: e.target.checked },
                      e.target.checked ? 'Hidden More dropdown' : 'Enabled More dropdown',
                    )
                  }
                />
              </label>
            </div>
          </div>

          {/* Recent Posts Quick-Pin Panel */}
          <div className="rounded-lg border border-border bg-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <h2 className="text-sm font-semibold">Recent Posts ({posts.length})</h2>
              <Link href={`${prefix}/dashboard/posts`} className="text-xs text-primary hover:underline">
                Manage All →
              </Link>
            </div>
            {posts.length === 0 ? (
              <div className="p-4 text-xs text-muted-foreground">
                No posts yet. Click <strong>+ Add Post</strong> above to publish one.
              </div>
            ) : (
              <div className="divide-y divide-border max-h-64 overflow-y-auto">
                {posts.slice(0, 8).map((post) => {
                  const postUrl = `/posts/${post.slug}`
                  const isPinned = pinnedSet.has(postUrl)
                  return (
                    <div key={String(post.id)} className="flex items-center justify-between gap-2 px-4 py-2 text-xs">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{post.title}</div>
                        <div className="truncate text-[10px] font-mono text-muted-foreground">{postUrl}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setUrlPlacement(postUrl, post.title, isPinned ? 'auto' : 'pin')}
                        className={`shrink-0 rounded border px-2 py-0.5 text-[10px] font-medium ${
                          isPinned
                            ? 'border-primary/40 bg-primary/10 text-primary'
                            : 'border-border text-muted-foreground hover:bg-muted'
                        }`}
                      >
                        {isPinned ? 'Pinned' : 'Pin'}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
