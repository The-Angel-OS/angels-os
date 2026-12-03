/**
 * Pure YouTube Description → Payload Lexical Formatter & Block Delineator.
 *
 * Turns raw, wall-of-text YouTube RSS/API descriptions into clean, readable
 * Payload Lexical nodes:
 *   - Drops redundant "Watch on YouTube: https://..." lines (the player already provides this)
 *   - Splits `---- SECTION ----` / `=== SECTION ===` dividers into `h3` headings
 *   - Breaks inline `Label: https://...` link dumps onto separate readable lines
 *   - Converts raw `https://...` URLs into clickable Lexical link nodes with clean display labels
 *   - Converts `MM:SS` / `H:MM:SS` chapter lines into clickable YouTube timestamp links
 *   - Separates YouTube Description (`blockName: 'youtube-description'`) from
 *     Reciprocal Summary/Chapters (`blockName: 'youtube-summary'`) and
 *     Chronicler Reports (`blockName: 'chronicle-report'`)
 *
 * Strictly uses `h2`/`h3`/`h4` (never `h1`, per Payload Content block validation).
 */
import {
  createHeadingNode,
  createLexicalContent,
  createLinkNode,
  createParagraphNode,
  createRichParagraphNode,
  createTextNode,
} from '@/utilities/lexicalHelpers'
import type { ReciprocalVideoMeta } from '@/utilities/videoReciprocalMeta'

function shortenUrlLabel(rawUrl: string): string {
  try {
    const u = new URL(rawUrl)
    const host = u.hostname.replace(/^www\./, '')
    const path = u.pathname.replace(/\/$/, '')
    const combined = `${host}${path}`
    return combined.length > 48 ? `${combined.slice(0, 45)}…` : combined
  } catch {
    return rawUrl.length > 48 ? `${rawUrl.slice(0, 45)}…` : rawUrl
  }
}

function buildTimestampHref(videoUrl: string | undefined, timestamp: string): string | null {
  if (!videoUrl) return null
  const parts = timestamp.split(':').map((n) => Number(n))
  if (parts.some((n) => !Number.isFinite(n))) return null
  const secs =
    parts.length === 3
      ? parts[0] * 3600 + parts[1] * 60 + parts[2]
      : parts.length === 2
        ? parts[0] * 60 + parts[1]
        : 0
  try {
    const u = new URL(videoUrl)
    u.searchParams.set('t', `${Math.max(0, Math.floor(secs))}s`)
    return u.toString()
  } catch {
    return videoUrl
  }
}

/**
 * Parse a single line of text into Lexical inline children, turning `https://...`
 * URLs into clickable link nodes.
 */
function lineToInlineChildren(line: string): unknown[] {
  const children: unknown[] = []
  const urlRe = /(https?:\/\/[^\s)<>]+)/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = urlRe.exec(line)) !== null) {
    if (m.index > last) {
      children.push(createTextNode(line.slice(last, m.index)))
    }
    // Strip trailing punctuation accidentally captured at sentence end
    let url = m[1]
    let trailing = ''
    while (/[.,;:!?]$/.test(url)) {
      trailing = url.slice(-1) + trailing
      url = url.slice(0, -1)
    }
    children.push(createLinkNode(url, shortenUrlLabel(url), true))
    if (trailing) children.push(createTextNode(trailing))
    last = m.index + m[0].length
  }
  if (last < line.length) {
    children.push(createTextNode(line.slice(last)))
  }
  return children.length ? children : [createTextNode(line)]
}

/**
 * Clean and segment a raw YouTube description (including single-line RSS blobs)
 * into logical blocks: section headings (`h3`), timestamped chapter lines, link
 * lines, and prose paragraphs.
 */
export function formatYouTubeDescriptionNodes(
  rawDescription: string | null | undefined,
  videoUrl?: string,
): unknown[] {
  if (!rawDescription || !rawDescription.trim()) return []

  // 1. Normalize line endings and strip any redundant "Watch on YouTube: ..." boilerplate
  let text = rawDescription
    .replace(/\r\n/g, '\n')
    .replace(/^From\s+.+?\s*·\s*Watch on YouTube:\s*https?:\/\/\S+\s*/gim, '')
    .trim()

  if (!text) return []

  // 2. Break inline `---- SECTION TITLE ----` or `=== SECTION ===` banners onto their own blocks
  text = text.replace(/\s*[-=]{3,}\s*([^-=\n]{3,80}?)\s*[-=]{3,}\s*/g, '\n\n### $1\n\n')

  // 3. When RSS collapses newlines around `Label: https://...`, split each link item onto its own line
  text = text.replace(
    /\s+(?=(?:[A-Z][A-Za-z0-9 &/'-]{1,36}):\s*https?:\/\/)/g,
    '\n',
  )
  // Also break right after a URL when followed by a new capitalized sentence/label
  text = text.replace(/(https?:\/\/[^\s]+)\s+(?=[A-Z0-9])/g, '$1\n')

  const rawBlocks = text
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)

  const nodes: unknown[] = []
  const seenBlocks = new Set<string>()

  for (const block of rawBlocks) {
    // Deduplicate identical repeated boilerplate sections (common in creator descriptions)
    const sig = block.toLowerCase().replace(/\s+/g, ' ').slice(0, 140)
    if (sig.length > 35 && seenBlocks.has(sig)) continue
    seenBlocks.add(sig)

    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)

    for (const line of lines) {
      // Section heading extracted from `---- TITLE ----`
      const headingMatch = /^###\s+(.+)$/.exec(line)
      if (headingMatch) {
        const cleanHeading = headingMatch[1].replace(/\s+/g, ' ').trim()
        if (cleanHeading) nodes.push(createHeadingNode(cleanHeading, 'h3'))
        continue
      }

      // Timestamp / Chapter line (`00:00 Intro` or `1:02:15 - Discussion`)
      const tsMatch = /^(\d{1,2}:\d{2}(?::\d{2})?)\s*(?:[-–—:]\s*)?(.+)$/.exec(line)
      if (tsMatch) {
        const ts = tsMatch[1]
        const label = tsMatch[2].trim()
        const href = buildTimestampHref(videoUrl, ts)
        if (href) {
          nodes.push(
            createRichParagraphNode([
              createLinkNode(href, ts, true, 1),
              createTextNode(` — ${label}`),
            ]),
          )
        } else {
          nodes.push(createParagraphNode(`${ts} — ${label}`))
        }
        continue
      }

      nodes.push(createRichParagraphNode(lineToInlineChildren(line)))
    }
  }

  return nodes
}

/**
 * Build cleanly delineated Payload `Content` blocks for a synced YouTube video post:
 *   1. `youtube-summary` (only when AI/deterministic reciprocal summary + chapters exist)
 *   2. `youtube-description` (formatted original YouTube description with clickable links)
 *
 * Never emits the redundant "Watch on YouTube: https://..." line, and stays strictly
 * separate from `chronicle-report` (Chronicler Enhanced Post Report) and `transcript`.
 */
export function buildYouTubePostContentBlocks(opts: {
  cleanTitle: string
  sourceUrl: string
  rawDescription?: string | null
  reciprocal?: ReciprocalVideoMeta | null
}): Array<Record<string, unknown>> {
  const { cleanTitle, sourceUrl, rawDescription, reciprocal } = opts
  const blocks: Array<Record<string, unknown>> = []

  // Block 1: Extended Metadata — Summary, Chapters & Topics (delineated from raw YT description)
  if (reciprocal && (reciprocal.summary || reciprocal.chapters.length >= 2 || reciprocal.keywords.length > 0)) {
    const summaryNodes: unknown[] = [createHeadingNode(cleanTitle, 'h2')]
    if (reciprocal.summary) {
      summaryNodes.push(createParagraphNode(reciprocal.summary))
    }
    if (reciprocal.chapters.length >= 2) {
      summaryNodes.push(createHeadingNode('Chapters & Timestamps', 'h3'))
      for (const ch of reciprocal.chapters) {
        const href = buildTimestampHref(sourceUrl, ch.timestamp)
        if (href) {
          summaryNodes.push(
            createRichParagraphNode([
              createLinkNode(href, ch.timestamp, true, 1),
              createTextNode(` — ${ch.label}`),
            ]),
          )
        } else {
          summaryNodes.push(createParagraphNode(`${ch.timestamp} — ${ch.label}`))
        }
      }
    }
    if (reciprocal.keywords.length > 0) {
      summaryNodes.push(createParagraphNode(`Topics: ${reciprocal.keywords.join(' · ')}`))
    }
    blocks.push({
      blockType: 'content',
      blockName: 'youtube-summary',
      columns: [{ size: 'full', richText: createLexicalContent(summaryNodes) }],
    })
  }

  // Block 2: Formatted Original YouTube Description (strictly delineated in its own block)
  const descNodes = formatYouTubeDescriptionNodes(rawDescription, sourceUrl)
  if (descNodes.length > 0) {
    const heading = blocks.length > 0
      ? createHeadingNode('YouTube Description', 'h3')
      : createHeadingNode(cleanTitle, 'h2')
    blocks.push({
      blockType: 'content',
      blockName: 'youtube-description',
      columns: [{ size: 'full', richText: createLexicalContent([heading, ...descNodes]) }],
    })
  }

  // Fallback if neither summary nor description was available: crisp title-only block (no redundant YT link)
  if (blocks.length === 0) {
    blocks.push({
      blockType: 'content',
      blockName: 'youtube-description',
      columns: [{ size: 'full', richText: createLexicalContent([createHeadingNode(cleanTitle, 'h2')]) }],
    })
  }

  return blocks
}

/**
 * Detect whether a legacy Post content block still contains the old unformatted
 * "Watch on YouTube:" boilerplate so `youtube-poll` can cleanly upgrade it.
 */
export function hasLegacyUnformattedDescription(layout: Array<Record<string, unknown>>): boolean {
  if (!Array.isArray(layout) || layout.length === 0) return false
  if (layout.some((b) => b?.blockName === 'youtube-description')) return false
  const first = layout[0]
  if (first?.blockType !== 'content') return false
  try {
    const serialized = JSON.stringify(first)
    return serialized.includes('Watch on YouTube:')
  } catch {
    return false
  }
}
