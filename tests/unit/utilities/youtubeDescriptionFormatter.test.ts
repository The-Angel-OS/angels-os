import { describe, expect, it } from 'vitest'
import {
  buildYouTubePostContentBlocks,
  formatYouTubeDescriptionNodes,
  hasLegacyUnformattedDescription,
} from '@/utilities/youtubeDescriptionFormatter'

describe('youtubeDescriptionFormatter', () => {
  it('strips redundant Watch on YouTube line, splits ---- banners into h3, deduplicates boilerplate, and linkifies URLs', () => {
    const raw =
      'From My Lunch Break · Watch on YouTube: https://www.youtube.com/watch?v=gyf7S27j2NQ\n' +
      'We push our Old World investigation into the Field Museum. ' +
      '---- TO BECOME A BADGE MEMBER ---- ' +
      'Join here: https://www.youtube.com/@Mylunchbreak/membership T-shirts: https://my-lunch-break.myspreadshop.com/all ' +
      '---- TO BECOME A BADGE MEMBER ---- ' +
      'Join here: https://www.youtube.com/@Mylunchbreak/membership T-shirts: https://my-lunch-break.myspreadshop.com/all'

    const nodes = formatYouTubeDescriptionNodes(raw, 'https://www.youtube.com/watch?v=gyf7S27j2NQ') as Array<{
      type: string
      tag?: string
      children?: Array<{ type: string; text?: string; fields?: { url?: string } }>
    }>

    const serialized = JSON.stringify(nodes)
    expect(serialized).not.toContain('Watch on YouTube:')
    expect(nodes.some((n) => n.type === 'heading' && n.tag === 'h3')).toBe(true)
    expect(nodes.some((n) => n.type === 'heading' && n.tag === 'h1')).toBe(false)

    // Links converted to real Lexical link nodes
    const allLinks = nodes.flatMap((n) => (n.children || []).filter((c) => c.type === 'link'))
    expect(allLinks.some((l) => l.fields?.url === 'https://www.youtube.com/@Mylunchbreak/membership')).toBe(true)
    expect(allLinks.some((l) => l.fields?.url === 'https://my-lunch-break.myspreadshop.com/all')).toBe(true)

    // Duplicate boilerplate block deduplicated (only 1 membership link)
    const membershipLinks = allLinks.filter((l) => l.fields?.url === 'https://www.youtube.com/@Mylunchbreak/membership')
    expect(membershipLinks).toHaveLength(1)
  })

  it('delineates youtube-summary and youtube-description into separate named Content blocks without h1', () => {
    const blocks = buildYouTubePostContentBlocks({
      cleanTitle: 'Road Trip Part 1 — US-41 North',
      sourceUrl: 'https://www.youtube.com/watch?v=abc123',
      rawDescription: 'Cruising up US-41 today.\n00:00 Intro\n04:15 Stopping in Dunnellon',
      reciprocal: {
        summary: 'A scenic drive north along US-41 with a stop in Dunnellon.',
        chapters: [
          { startSec: 0, timestamp: '00:00', label: 'Intro' },
          { startSec: 255, timestamp: '04:15', label: 'Dunnellon Stop' },
        ],
        keywords: ['US-41', 'Dunnellon', 'Road Trip'],
        youtubeDescription: '...',
        generator: 'gemini',
      },
    })

    expect(blocks.map((b) => b.blockName)).toEqual(['youtube-summary', 'youtube-description'])
    const serialized = JSON.stringify(blocks)
    expect(serialized).not.toContain('"tag":"h1"')
    expect(serialized).not.toContain('Watch on YouTube:')
    expect(serialized).toContain('t=255s')
  })

  it('detects legacy unformatted Watch on YouTube descriptions', () => {
    expect(
      hasLegacyUnformattedDescription([
        { blockType: 'content', columns: [{ richText: { text: 'From X · Watch on YouTube: https://youtu.be/1' } }] },
      ]),
    ).toBe(true)
    expect(
      hasLegacyUnformattedDescription([
        { blockType: 'content', blockName: 'youtube-description', columns: [] },
      ]),
    ).toBe(false)
  })
})
