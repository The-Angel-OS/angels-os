import { redirect } from 'next/navigation'

type SearchParams = { [key: string]: string | string[] | undefined }

type Props = {
  searchParams: Promise<SearchParams>
}

/**
 * Canonical redirect: `/episodes` is a filtered view of `/posts` (video archive).
 * Keeps one single infinite-scroll Posts spine across every portal with zero duplicate UI.
 */
export default async function EpisodesRedirectPage({ searchParams }: Props) {
  const { q: searchValue, page: pageParam } = (await searchParams) || {}
  const sp = new URLSearchParams({ sourceTypes: 'youtube,vimeo', view: 'all' })
  if (typeof searchValue === 'string' && searchValue.trim()) {
    sp.set('q', searchValue.trim())
  }
  const pageRaw = Array.isArray(pageParam) ? pageParam[0] : pageParam
  const page = Number.parseInt(pageRaw || '1', 10)
  if (Number.isFinite(page) && page > 1) {
    sp.set('page', String(page))
  }
  redirect(`/posts?${sp.toString()}`)
}
