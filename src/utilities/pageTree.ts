/**
 * Pure DNN / Oqtane-style Page-Tree utilities.
 *
 * Keeps tree construction, cycle detection, and sibling `navOrder` arithmetic
 * deterministic and unit-testable, driving `pagesNav.ts` directly with zero
 * database migrations.
 */

import type { PageAccessLevel } from './pageAccess'

export interface PageTreeItem {
  id: string | number
  title: string
  slug: string
  _status: 'published' | 'draft' | string
  showInNav: boolean
  navLabel: string | null
  navOrder: number | null
  access: PageAccessLevel | string
  parent: string | number | null
  updatedAt: string
}

export interface PageTreeNode extends PageTreeItem {
  depth: number
  children: PageTreeNode[]
}

export const VALID_PAGE_ACCESS_LEVELS: ReadonlySet<string> = new Set<PageAccessLevel>([
  'public',
  'authenticated',
  'members',
  'good_standing',
])

/** Normalize a Payload relationship value (scalar id or populated doc) to string | null. */
export function normalizeParentId(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null
  if (typeof raw === 'object' && raw !== null && 'id' in raw) {
    const id = (raw as { id?: unknown }).id
    return id === null || id === undefined || id === '' ? null : String(id)
  }
  return String(raw)
}

/** Sort pages identically to `pagesNav.ts`: navOrder ascending (blank last), then display label. */
export function comparePageNavOrder(a: PageTreeItem, b: PageTreeItem): number {
  const ao = typeof a.navOrder === 'number' && Number.isFinite(a.navOrder) ? a.navOrder : Number.POSITIVE_INFINITY
  const bo = typeof b.navOrder === 'number' && Number.isFinite(b.navOrder) ? b.navOrder : Number.POSITIVE_INFINITY
  if (ao !== bo) return ao - bo
  const al = String(a.navLabel || a.title || a.slug || '')
  const bl = String(b.navLabel || b.title || b.slug || '')
  return al.localeCompare(bl)
}

/**
 * Detect whether setting `pageId.parent = proposedParentId` would create a
 * self-reference or cycle in the page tree.
 */
export function wouldCreateCycle(
  pages: ReadonlyArray<{ id: string | number; parent?: unknown }>,
  pageId: string | number,
  proposedParentId: string | number | null | undefined,
): boolean {
  const targetId = String(pageId)
  const startParent = normalizeParentId(proposedParentId)
  if (!startParent) return false
  if (startParent === targetId) return true

  const parentMap = new Map<string, string | null>()
  for (const p of pages) {
    parentMap.set(String(p.id), normalizeParentId(p.parent))
  }

  const visited = new Set<string>([targetId])
  let cursor: string | null = startParent
  while (cursor) {
    if (visited.has(cursor)) return true
    visited.add(cursor)
    cursor = parentMap.get(cursor) ?? null
  }
  return false
}

/**
 * Build a deterministic hierarchical tree from a flat list of pages.
 * Any page whose parent does not exist in `pages` (or would cycle) is safely
 * promoted to root so no page can ever disappear from the editor.
 */
export function buildPageTree(pages: ReadonlyArray<PageTreeItem>): PageTreeNode[] {
  const byId = new Map<string, PageTreeItem>()
  for (const p of pages) {
    byId.set(String(p.id), p)
  }

  const childrenByParent = new Map<string | null, PageTreeItem[]>()
  const pushChild = (parentKey: string | null, item: PageTreeItem) => {
    const list = childrenByParent.get(parentKey)
    if (list) list.push(item)
    else childrenByParent.set(parentKey, [item])
  }

  for (const p of pages) {
    const pid = normalizeParentId(p.parent)
    if (pid && pid !== String(p.id) && byId.has(pid) && !wouldCreateCycle(pages, p.id, pid)) {
      pushChild(pid, p)
    } else {
      pushChild(null, p)
    }
  }

  const buildBranch = (parentKey: string | null, depth: number, seen: Set<string>): PageTreeNode[] => {
    const items = (childrenByParent.get(parentKey) ?? []).slice().sort(comparePageNavOrder)
    const nodes: PageTreeNode[] = []
    for (const item of items) {
      const idStr = String(item.id)
      if (seen.has(idStr)) continue
      seen.add(idStr)
      nodes.push({
        ...item,
        depth,
        children: buildBranch(idStr, depth + 1, seen),
      })
    }
    return nodes
  }

  return buildBranch(null, 0, new Set<string>())
}

/**
 * Compute clean 10-stepped `navOrder` values (`10, 20, 30, ...`) when moving
 * `draggedId` before or after `targetId` within a sibling list.
 */
export function computeSiblingReorder(
  siblings: ReadonlyArray<PageTreeItem>,
  draggedId: string | number,
  targetId: string | number,
  position: 'before' | 'after',
): Array<{ id: string | number; navOrder: number }> {
  const dragKey = String(draggedId)
  const targetKey = String(targetId)
  if (dragKey === targetKey) return []

  const ordered = siblings.slice().sort(comparePageNavOrder)
  const dragged = ordered.find((s) => String(s.id) === dragKey)
  if (!dragged) return []

  const withoutDragged = ordered.filter((s) => String(s.id) !== dragKey)
  const targetIdx = withoutDragged.findIndex((s) => String(s.id) === targetKey)
  if (targetIdx === -1) return []

  const insertIdx = position === 'before' ? targetIdx : targetIdx + 1
  withoutDragged.splice(insertIdx, 0, dragged)

  return withoutDragged.map((item, idx) => ({
    id: item.id,
    navOrder: (idx + 1) * 10,
  }))
}

/**
 * Compute clean 10-stepped `navOrder` updates when nudging a page up or down
 * by one slot among its siblings.
 */
export function computeSiblingNudge(
  siblings: ReadonlyArray<PageTreeItem>,
  pageId: string | number,
  direction: 'up' | 'down',
): Array<{ id: string | number; navOrder: number }> {
  const ordered = siblings.slice().sort(comparePageNavOrder)
  const idx = ordered.findIndex((s) => String(s.id) === String(pageId))
  if (idx === -1) return []
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1
  if (swapIdx < 0 || swapIdx >= ordered.length) return []

  const next = ordered.slice()
  const [moved] = next.splice(idx, 1)
  next.splice(swapIdx, 0, moved)

  return next.map((item, i) => ({
    id: item.id,
    navOrder: (i + 1) * 10,
  }))
}

/** Flatten a tree into depth-annotated rows (useful for parent dropdowns and testing). */
export function flattenPageTree(nodes: ReadonlyArray<PageTreeNode>): PageTreeNode[] {
  const out: PageTreeNode[] = []
  const walk = (branch: ReadonlyArray<PageTreeNode>) => {
    for (const node of branch) {
      out.push(node)
      if (node.children.length > 0) walk(node.children)
    }
  }
  walk(nodes)
  return out
}
