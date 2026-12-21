export const categories = [
  'home',
  'story',
  'shop',
  'product',
  'other',
  'basket',
  'handoff',
  'sign',
] as const
export type Category = (typeof categories)[number]
export function measure(v: unknown) {
  if (!v || typeof v !== 'object') return null
  const { kind, seconds, depth, exit, consent, source } = v as Record<string, unknown>
  if (
    consent !== true ||
    !categories.includes(kind as Category) ||
    typeof seconds !== 'number' ||
    !Number.isInteger(seconds) ||
    seconds < 0 ||
    seconds > 1800 ||
    typeof depth !== 'number' ||
    ![0, 25, 50, 75, 100].includes(depth) ||
    typeof exit !== 'boolean' ||
    !(source === 'direct' || source === 'sign')
  )
    return null
  if (['basket', 'handoff', 'sign'].includes(String(kind)) && (seconds || depth || exit))
    return null
  return { kind: kind as Category, seconds, depth, exit, source }
}
export function group(path: string): Category {
  if (path === '/') return 'home'
  if (/^\/(posts|videos)\//.test(path)) return 'story'
  if (/^\/products\//.test(path)) return 'product'
  return /^\/shop\/?$/.test(path) ? 'shop' : 'other'
}
