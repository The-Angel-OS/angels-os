import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { RenderHero } from '../../src/heros/RenderHero'

vi.mock('@/providers/HeaderTheme', () => ({ useHeaderTheme: () => ({ setHeaderTheme: vi.fn() }) }))
vi.mock('@/components/Link', () => ({ CMSLink: () => <a>Link</a> }))
vi.mock('@/components/RichText', () => ({ RichText: () => <span>Copy</span> }))
vi.mock('@/components/Media', () => ({
  Media: ({ objectPosition }: { objectPosition?: string }) => <img alt="" style={{ objectPosition }} />,
}))

const media = { url: '/photo.jpg', mimeType: 'image/jpeg', focalX: 8, focalY: 91, caption: {} } as never
for (const type of ['mediumImpact', 'highImpact'] as const) {
  it(type + ' expands only for illustrated posts', () => {
    const render = (postCover: boolean, resource = media) =>
      renderToStaticMarkup(<RenderHero type={type} postCover={postCover} media={resource} />)
    const article = render(true)
    expect(article).toContain('data-post-cover')
    expect(article).toContain('object-position:8% 91%')
    expect(article).not.toContain('rounded-')
    expect(render(false)).toContain('rounded-')
    expect(render(false)).not.toContain('data-post-cover')
    expect(render(true, { url: '/movie', mimeType: 'video/mp4' } as never)).not.toContain('data-post-cover')
    if (type === 'mediumImpact') expect(article).toContain('Copy')
  })
}
it('preserves an explicit contain fit and text', () => {
  const out = renderToStaticMarkup(<RenderHero type="highImpact" postCover media={media} mediaFit="contain" richText={{} as never} />)
  expect(out).not.toContain('object-position')
  expect(out).toContain('Copy')
})
