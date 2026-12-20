import { expect, it } from 'vitest'
import { coverFocus, isPostImage } from '../../src/heros/postCover'

it('widens populated images, including older uploads without MIME metadata', () => {
  expect(isPostImage({ url: '/image', mimeType: 'image/webp' })).toBe(true)
  expect(isPostImage({ url: '/legacy' })).toBe(true)
})
it('leaves videos and unresolved uploads alone', () => {
  for (const media of [null, 7, {}, { url: '/movie', mimeType: 'video/mp4' }]) {
    expect(isPostImage(media)).toBe(false)
  }
})
it('respects focal points at the edges and centers missing coordinates', () => {
  expect(coverFocus({ focalX: 0, focalY: 100 })).toBe('0% 100%')
  expect(coverFocus({ focalY: 72 })).toBe('50% 72%')
  expect(coverFocus({})).toBe('50% 50%')
})
