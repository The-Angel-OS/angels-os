import { redirect } from 'next/navigation'

type Args = {
  params: Promise<{ pageNumber: string }>
}

/**
 * Legacy `/episodes/page/[pageNumber]` fallback — redirects cleanly into the
 * infinite-scroll `/episodes` archive (preserving `?page=N`) so bookmarked
 * pagination links never 404.
 */
export default async function EpisodesPageNumberRedirect({ params }: Args) {
  const { pageNumber } = await params
  const parsed = Number.parseInt(pageNumber, 10)
  const page = Number.isFinite(parsed) && parsed > 1 ? parsed : 1
  redirect(page > 1 ? `/episodes?page=${page}` : '/episodes')
}
