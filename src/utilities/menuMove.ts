import { wouldCreateCycle, type PageTreeItem } from './pageTree'

export type DropPosition = 'before' | 'inside' | 'after'
export function moveBranch(
  items: PageTreeItem[],
  source: string,
  target: string,
  position: DropPosition,
) {
  const from = items.find((x) => String(x.id) === source)
  const to = items.find((x) => String(x.id) === target)
  if (!from || !to || source === target) return null
  const parent = position === 'inside' ? to.id : (to.parent ?? null)
  if (parent != null && wouldCreateCycle(items, from.id, parent)) return null
  const group = items
    .filter((x) => x !== from && String(x.parent ?? '') === String(parent ?? ''))
    .sort((a, b) => (a.navOrder ?? 999) - (b.navOrder ?? 999))
  const index =
    position === 'inside' ? group.length : group.indexOf(to) + (position === 'after' ? 1 : 0)
  group.splice(index, 0, from)
  return items.map((x) => {
    const i = group.indexOf(x)
    return i < 0 ? x : { ...x, parent, navOrder: i + 1 }
  })
}
export function branchPatches(items: PageTreeItem[], next: PageTreeItem[]) {
  return next
    .filter((x, i) => x.navOrder !== items[i].navOrder || x.parent !== items[i].parent)
    .map(({ id, parent, navOrder }) => ({ id, parent: parent ?? null, navOrder: navOrder ?? null }))
}
