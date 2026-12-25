export function isLeoThread(slug: unknown): slug is string {
  return typeof slug === 'string' && /^dm-.*-leo$/i.test(slug)
}
