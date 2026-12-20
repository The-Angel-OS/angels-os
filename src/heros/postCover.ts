import type { Media } from '@/payload-types'

type Cover = Pick<Media, 'mimeType' | 'url' | 'focalX' | 'focalY'>

export function isPostImage(media: Cover | number | null | undefined) {
  return Boolean(media && typeof media === 'object' && media.url &&
    (!media.mimeType || media.mimeType.startsWith('image/')))
}

export function coverFocus(media: Cover) {
  const percent = (value?: number | null) => Math.max(0, Math.min(100, value ?? 50)) + '%'
  return percent(media.focalX) + ' ' + percent(media.focalY)
}
