import { redirect } from 'next/navigation'

type Args = {
  params: Promise<{ pageNumber: string }>
}

/**
 * Legacy `/episodes/page/[pageNumber]` redirect straight into the single canonical
 * infinite-scroll `/posts` archive — eliminates `/episodes/page/2` 404s permanently.
 */
export default async function EpisodesPageNumberRedirect({ params }: Args) {
  const { pageNumber } = await params
  const parsed = Number.parseInt(pageNumber, 10)
  const sp = new URLSearchParams({ sourceTypes: 'youtube,vimeo', view: 'all' })
  if (Number.isFinite(parsed) && parsed > 1) {
    sp.set('page', String(parsed))
  }
  redirect(`/posts?${sp.toString()}`)
}
