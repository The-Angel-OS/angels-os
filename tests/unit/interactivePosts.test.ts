import { describe, expect, it } from 'vitest'
import { experiences } from '../../src/components/Interactive/experiences'

function content(...urls: string[]) {
  return {
    blockType: 'content',
    blockName: 'interactive-player',
    columns: urls.map(url => ({ enableLink: true, link: { label: 'Title', url } })),
  }
}

describe('interactive posts', () => {
  it('keeps ordinary articles unchanged', () => {
    expect(experiences([{ ...content('https://itch.io/embed-upload/123'), blockName: '' }])).toEqual([])
  })
  it('recognizes the original Lexical download without modifying the release', () => {
    const url = 'https://pub-ed4eb11a0460494d9f2afc84c70e988c.r2.dev/hm001-r01.zip'
    const block = { blockType: 'content', columns: [{ richText: { root: { children: [{ children: [{ fields: { url } }] }] } } }] }
    expect(experiences([block, block])).toMatchObject([{ src: '/experiences/hm001-r01.html', download: url }])
  })
  it('only embeds the approved provider and preserves credit and download', () => {
    const url = 'https://itch.io/embed-upload/123?color=abc'
    expect(experiences([content(url, 'https://creator.example/', 'https://creator.example/file')]))
      .toMatchObject([{ src: url, credit: 'https://creator.example/', download: 'https://creator.example/file' }])
    expect(experiences([content('https://itch.io.example.org/embed-upload/123')])[0].src).toBeUndefined()
    expect(experiences([content('javascript:alert(1)')])).toEqual([])
  })
})
