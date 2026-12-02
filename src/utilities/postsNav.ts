/**
 * Posts-latest dropdown — hang the most recent posts under the Posts nav item,
 * each carrying its meta/OG image so the dropdown renders a thumbnail ("the meta
 * icon of those"). Same children mechanism as pagesNav, plus an `image`.
 *
 * Pure + testable; the server resolves the thumbnail URL and passes it in.
 */

export interface PostLite {
  slug?: string | null
  title?: string | null
  /** Resolved thumbnail URL (meta.image → media sizes.thumbnail/url). */
  image?: string | null
  /** Optional access level ('public' | 'members' | 'good_standing' | etc.). */
  access?: string | null
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type NavItem = any

/**
 * True when a URL points to an actual video (YouTube watch/shorts/live/embed, youtu.be, Vimeo).
 * Crucially returns FALSE for YouTube Community text posts (`youtube.com/post/...`),
 * which are written social posts rather than video episodes.
 */
export function isVideoPostUrl(url?: string | null): boolean {
  if (!url || typeof url !== 'string') return false
  const lower = url.toLowerCase()
  if (lower.includes('youtube.com/post/')) return false
  return (
    lower.includes('youtube.com/watch') ||
    lower.includes('youtube.com/shorts/') ||
    lower.includes('youtube.com/live/') ||
    lower.includes('youtube.com/embed/') ||
    lower.includes('youtu.be/') ||
    lower.includes('vimeo.com/')
  )
}

export const isEpisodesItem = (item: NavItem): boolean => {
  const link = item?.link
  const url = link?.url?.toLowerCase()
  const label = typeof link?.label === 'string' ? link.label.toLowerCase() : ''
  return (
    url === '/episodes' ||
    url === '/shows' ||
    url === '/videos' ||
    label === 'episodes' ||
    label === 'shows' ||
    label === 'videos' ||
    label === 'video log' ||
    label === 'investigations'
  )
}

export const isPostsItem = (item: NavItem): boolean => {
  const link = item?.link
  const url = link?.url?.toLowerCase()
  const label = typeof link?.label === 'string' ? link.label.toLowerCase() : ''
  if (
    url === '/episodes' ||
    url === '/shows' ||
    url === '/videos' ||
    label === 'episodes' ||
    label === 'shows' ||
    label === 'videos' ||
    label === 'video log' ||
    label === 'investigations'
  ) {
    return false
  }
  return (
    url === '/posts' ||
    label === 'posts' ||
    label === 'news' ||
    label === 'articles' ||
    label === 'blog'
  )
}

const postToChild = (p: PostLite, basePath: string = '/posts'): NavItem => ({
  link: { type: 'custom', label: (p.title || p.slug) as string, url: `${basePath}/${p.slug}` },
  ...(p.image ? { image: p.image } : {}),
  ...(p.access && p.access !== 'public' ? { membersOnly: true } : {}),
})

/**
 * Inject the latest episodes as children of the Episodes nav item.
 */
export function injectEpisodesUnderNav(
  navItems: NavItem[],
  episodes: PostLite[],
  opts: { max?: number; skipIfHasChildren?: boolean } = {},
): NavItem[] {
  const max = opts.max ?? 1000
  const skipIfHasChildren = opts.skipIfHasChildren ?? false
  const items = Array.isArray(navItems) ? navItems : []

  const episodeChildren = (Array.isArray(episodes) ? episodes : [])
    .filter((p): p is PostLite & { slug: string } => Boolean(p?.slug))
    .slice(0, max)
    .map((p) => postToChild(p, '/posts'))

  if (episodeChildren.length === 0) return items

  let injected = false
  return items.map((item) => {
    if (injected || !isEpisodesItem(item)) return item
    injected = true
    const existing = Array.isArray(item.children) ? item.children : []
    if (skipIfHasChildren && existing.length > 0) return item
    const existingUrls = new Set(existing.map((c: NavItem) => c?.link?.url))
    const merged = [...existing, ...episodeChildren.filter((c) => !existingUrls.has(c.link.url))]
    return { ...item, children: merged }
  })
}

/**
 * Inject the latest posts as children of the Posts nav item. Returns navItems
 * unchanged when there are no eligible posts. `max` caps the dropdown (default 5).
 * Manually-authored children are preserved; posts merge in (deduped by URL).
 */
export function injectPostsUnderNav(
  navItems: NavItem[],
  posts: PostLite[],
  opts: { max?: number; skipIfHasChildren?: boolean } = {},
): NavItem[] {
  const max = opts.max ?? 5
  const skipIfHasChildren = opts.skipIfHasChildren ?? false
  const items = Array.isArray(navItems) ? navItems : []

  const postChildren = (Array.isArray(posts) ? posts : [])
    .filter((p): p is PostLite & { slug: string } => Boolean(p?.slug))
    .slice(0, max)
    .map((p) => postToChild(p, '/posts'))

  if (postChildren.length === 0) return items

  let injected = false
  return items.map((item) => {
    if (injected || !isPostsItem(item)) return item
    injected = true
    const existing = Array.isArray(item.children) ? item.children : []
    if (skipIfHasChildren && existing.length > 0) return item
    const existingUrls = new Set(existing.map((c: NavItem) => c?.link?.url))
    const merged = [...existing, ...postChildren.filter((c) => !existingUrls.has(c.link.url))]
    return { ...item, children: merged }
  })
}
