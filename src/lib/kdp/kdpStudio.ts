/**
 * Sprint J — Angel OS KDP & Coloring Book Studio Core Engine
 *
 * Pure, zero-dependency module:
 *  - Amazon KDP trim & spine math (exact 0.002252"/page white paper, 0.125" bleed)
 *  - Strict black-and-white line-art coloring page prompt engineering
 *  - Deterministic PDF 1.4 binary assembler embedding JPEG illustrations (/DCTDecode)
 *    for both KDP Interior PDFs (with Title/Copyright/Belongs-To + alternating blank
 *    reverse pages) and Full-Wrap Cover PDFs (back + spine + front + barcode safe box).
 */

export interface KdpPageSpec {
  index: number
  title: string
  prompt: string
  mediaId?: number | string | null
  imageUrl?: string | null
}

export interface KdpBookProject {
  id: string
  tenantId: number | string
  title: string
  subtitle: string
  authorName: string
  theme: string
  targetAudience: string
  styleGuide: string
  blurb: string
  keywords: string[]
  categories: string[]
  trimWidthIn: number
  trimHeightIn: number
  includeBlankBacks: boolean
  coverPrompt: string
  coverMediaId?: number | string | null
  coverImageUrl?: string | null
  pages: KdpPageSpec[]
  publishedProductId?: number | string | null
  publishedProductSlug?: string | null
  createdAt: string
  updatedAt: string
}

export interface KdpCoverDimensions {
  totalInteriorPages: number
  spineWidthIn: number
  fullWidthIn: number
  fullHeightIn: number
  fullWidthPt: number
  fullHeightPt: number
  bleedIn: number
}

export interface KdpNichePreset {
  id: string
  label: string
  theme: string
  targetAudience: string
  styleGuide: string
  sampleSubjects: string[]
}

export const KDP_NICHE_PRESETS: KdpNichePreset[] = [
  {
    id: 'cozy-cottagecore',
    label: 'Cozy Cottagecore & Hygge',
    theme: 'Cozy Cottagecore & Hygge Living',
    targetAudience: 'Teens & Adults (Stress Relief)',
    styleGuide: 'bold clean black ink outlines, charming hand-drawn storybook line art, cozy interior and garden scenes, generous open spaces for alcohol markers',
    sampleSubjects: [
      'A cozy sunlit reading nook with a steaming teacup, stacked books, and a sleeping tabby cat on a knitted blanket',
      'A rustic cottage kitchen windowsill with potted herbs, fresh sourdough bread, and hanging copper pots',
      'A whimsical garden greenhouse filled with blooming sunflowers, watering cans, and butterflies',
      'An autumn fireplace hearth with carved pumpkins, glowing candles, and wool socks',
      'A woodland picnic basket on a checkered quilt beside mushrooms and wildflowers',
      'A vintage apothecary shelf with glass jars of dried lavender, honey, and botanical sketches',
    ],
  },
  {
    id: 'biblical-verses',
    label: 'Biblical Verses & Faith',
    theme: 'Inspiring Scripture & Floral Devotional',
    targetAudience: 'Adults & Families',
    styleGuide: 'crisp black ink line art, decorative botanical wreaths, doves, olive branches, stained-glass geometric frames, pure white background',
    sampleSubjects: [
      'A peaceful dove carrying an olive branch framed by blooming lilies and geometric border patterns',
      'An open Bible resting on a wooden table surrounded by wildflowers and rays of morning light',
      'A shepherd guiding sheep across rolling hills beneath a starry night sky',
      'A grand botanical wreath of roses, vines, and wheat stalks with an open center frame',
      'A lighthouse standing firm on coastal rocks with gentle waves and seagulls',
      'A tranquil mountain valley stream with deer drinking beside pine trees',
    ],
  },
  {
    id: 'old-world-architecture',
    label: 'Old World Architecture & Cathedrals',
    theme: 'Old World Grand Architecture & Star Forts',
    targetAudience: 'Adults & History Enthusiasts',
    styleGuide: 'detailed architectural pen-and-ink line drawing, clean crisp black lines on pure white background, no gray wash, symmetrical facades',
    sampleSubjects: [
      'A grand 19th-century Beaux-Arts railway terminal with soaring arched glass roofs and clock tower',
      'An ornate neoclassical domed rotunda surrounded by Corinthian columns and reflecting pools',
      'A historic European star fort citadel viewed from an elevated angle with stone bastions and moat',
      'A towering Gothic cathedral facade with rose window, flying buttresses, and carved spires',
      'An exhibition palace pavilion from a grand World Fair with ornate ironwork and fountains',
      'A historic stone arched viaduct spanning a misty mountain gorge',
    ],
  },
  {
    id: 'bold-easy-animals',
    label: 'Bold & Easy Cute Animals',
    theme: 'Bold & Easy Adorable Animals',
    targetAudience: 'Kids Ages 4–8 & Beginner Colorists',
    styleGuide: 'extra-thick clean black outlines, simple kawaii storybook style, minimal background clutter, large easy-to-color shapes',
    sampleSubjects: [
      'A happy baby bear wearing a knit scarf holding a jar of honey',
      'A smiling golden retriever puppy sitting in a field of big daisies',
      'A cheerful frog sitting on a giant lily pad under a friendly sun',
      'A fluffy bunny gardening with a tiny wheelbarrow full of carrots',
      'A sleepy red panda curled up on a tree branch with floating stars',
      'A playful baby elephant splashing in a puddle with floating bubbles',
    ],
  },
]

const PT_PER_INCH = 72
const KDP_BLEED_IN = 0.125
const WHITE_PAPER_THICKNESS_IN = 0.002252
const CREAM_PAPER_THICKNESS_IN = 0.0025

/**
 * Compute exact Amazon KDP paperback interior page count & full-wrap cover dimensions.
 * Front matter = 4 pages (Title, Copyright, Belongs To, Blank).
 * Each illustration = 2 pages when includeBlankBacks is true (front + blank back), else 1.
 * KDP requires minimum 24 pages and an even page count.
 */
export function calculateKdpCoverDimensions(opts: {
  designCount: number
  includeBlankBacks?: boolean
  trimWidthIn?: number
  trimHeightIn?: number
  paperType?: 'white' | 'cream'
}): KdpCoverDimensions {
  const trimWidthIn = opts.trimWidthIn ?? 8.5
  const trimHeightIn = opts.trimHeightIn ?? 11
  const includeBlankBacks = opts.includeBlankBacks ?? true
  const paperThickness = opts.paperType === 'cream' ? CREAM_PAPER_THICKNESS_IN : WHITE_PAPER_THICKNESS_IN

  const frontMatterPages = 4
  const bodyPages = Math.max(1, opts.designCount) * (includeBlankBacks ? 2 : 1)
  let totalInteriorPages = Math.max(24, frontMatterPages + bodyPages)
  if (totalInteriorPages % 2 !== 0) totalInteriorPages += 1

  const spineWidthIn = Number((totalInteriorPages * paperThickness).toFixed(4))
  const fullWidthIn = Number((trimWidthIn * 2 + spineWidthIn + KDP_BLEED_IN * 2).toFixed(4))
  const fullHeightIn = Number((trimHeightIn + KDP_BLEED_IN * 2).toFixed(4))

  return {
    totalInteriorPages,
    spineWidthIn,
    fullWidthIn,
    fullHeightIn,
    fullWidthPt: Number((fullWidthIn * PT_PER_INCH).toFixed(2)),
    fullHeightPt: Number((fullHeightIn * PT_PER_INCH).toFixed(2)),
    bleedIn: KDP_BLEED_IN,
  }
}

/**
 * Build a strict Amazon KDP coloring-book line-art prompt for Google Imagen.
 */
export function buildColoringPagePrompt(subject: string, styleGuide: string): string {
  return [
    `Black and white coloring book page illustration of: ${subject.trim()}.`,
    `Style: ${styleGuide.trim()}.`,
    'CRITICAL RULES: pure white background (#FFFFFF), crisp solid black ink outlines only, zero grayscale shading, zero gradients, zero color fills, zero text or watermarks, centered composition with generous white margin around edges, clean printable 300-DPI line art.',
  ].join(' ')
}

export function buildCoverArtPrompt(title: string, theme: string, targetAudience: string): string {
  return [
    `Vibrant, professional full-color paperback coloring book front cover illustration for "${title.trim()}".`,
    `Theme: ${theme.trim()}. Target audience: ${targetAudience.trim()}.`,
    'Rich saturated colors, inviting commercial Amazon bestseller aesthetic, balanced focal composition, crisp clean illustration, NO text, NO letters, NO logos, NO watermarks.',
  ].join(' ')
}

// ─── Minimal Zero-Dependency PDF 1.4 Binary Builder ──────────────────────────

function escapePdfText(input: string): string {
  return input
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
}

function wrapTextLines(text: string, maxChars: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ')
  const lines: string[] = []
  let current = ''
  for (const w of words) {
    if (!w) continue
    if ((current + ' ' + w).trim().length > maxChars) {
      if (current) lines.push(current)
      current = w
    } else {
      current = (current + ' ' + w).trim()
    }
  }
  if (current) lines.push(current)
  return lines
}

export interface PdfJpegImage {
  data: Buffer
  width: number
  height: number
}

interface PdfPageDef {
  widthPt: number
  heightPt: number
  contentStream: string
  image?: PdfJpegImage
}

function buildPdfBinary(pages: PdfPageDef[]): Buffer {
  const chunks: Buffer[] = []
  const offsets: number[] = [0]
  let byteOffset = 0

  const pushStr = (s: string) => {
    const b = Buffer.from(s, 'latin1')
    chunks.push(b)
    byteOffset += b.length
  }
  const pushBuf = (b: Buffer) => {
    chunks.push(b)
    byteOffset += b.length
  }

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n')

  // Object 1: Catalog, Object 2: Pages, Object 3: Helvetica, Object 4: Helvetica-Bold
  const totalFixedObjs = 4
  const pageObjNums: number[] = []

  // Pre-assign object numbers per page: [PageObj, ContentObj, (optional ImageObj)]
  let nextObjNum = totalFixedObjs + 1
  const pagePlan = pages.map((p) => {
    const pageObj = nextObjNum++
    const contentObj = nextObjNum++
    const imageObj = p.image ? nextObjNum++ : null
    pageObjNums.push(pageObj)
    return { p, pageObj, contentObj, imageObj }
  })

  const writeObj = (objNum: number, body: string | Buffer[]) => {
    offsets[objNum] = byteOffset
    pushStr(`${objNum} 0 obj\n`)
    if (typeof body === 'string') {
      pushStr(body)
    } else {
      for (const part of body) pushBuf(part)
    }
    pushStr('\nendobj\n')
  }

  writeObj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  writeObj(
    2,
    `<< /Type /Pages /Count ${pageObjNums.length} /Kids [ ${pageObjNums.map((n) => `${n} 0 R`).join(' ')} ] >>`,
  )
  writeObj(3, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  writeObj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>')

  for (const item of pagePlan) {
    const { p, pageObj, contentObj, imageObj } = item
    const xObjPart = imageObj ? ` /XObject << /Im1 ${imageObj} 0 R >>` : ''
    writeObj(
      pageObj,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.widthPt} ${p.heightPt}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xObjPart} >> /Contents ${contentObj} 0 R >>`,
    )

    const streamBuf = Buffer.from(p.contentStream, 'latin1')
    writeObj(contentObj, [
      Buffer.from(`<< /Length ${streamBuf.length} >>\nstream\n`, 'latin1'),
      streamBuf,
      Buffer.from('\nendstream', 'latin1'),
    ])

    if (p.image && imageObj) {
      writeObj(imageObj, [
        Buffer.from(
          `<< /Type /XObject /Subtype /Image /Width ${p.image.width} /Height ${p.image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.image.data.length} >>\nstream\n`,
          'latin1',
        ),
        p.image.data,
        Buffer.from('\nendstream', 'latin1'),
      ])
    }
  }

  const xrefOffset = byteOffset
  const totalObjs = nextObjNum
  pushStr(`xref\n0 ${totalObjs}\n`)
  pushStr('0000000000 65535 f \n')
  for (let i = 1; i < totalObjs; i++) {
    const off = String(offsets[i] || 0).padStart(10, '0')
    pushStr(`${off} 00000 n \n`)
  }
  pushStr(`trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`)

  return Buffer.concat(chunks as unknown as Uint8Array[])
}

/**
 * Assemble a KDP-ready Interior PDF (8.625" x 11.25" with 0.125" bleed).
 * Includes: Title Page, Copyright Page, "This Book Belongs To" Page, Blank Page,
 * followed by each coloring page (optionally paired with a blank reverse page).
 */
export function assembleKdpInteriorPdf(
  book: Pick<KdpBookProject, 'title' | 'subtitle' | 'authorName' | 'trimWidthIn' | 'trimHeightIn' | 'includeBlankBacks'>,
  illustrations: Array<{ title: string; image?: PdfJpegImage | null }>,
): Buffer {
  const widthPt = Number(((book.trimWidthIn + KDP_BLEED_IN) * PT_PER_INCH).toFixed(2))
  const heightPt = Number(((book.trimHeightIn + KDP_BLEED_IN * 2) * PT_PER_INCH).toFixed(2))
  const year = new Date().getFullYear()
  const pages: PdfPageDef[] = []

  // Page 1: Title Page
  const titleLines = wrapTextLines(book.title, 26)
  const subtitleLines = wrapTextLines(book.subtitle || 'A Coloring Book Edition', 46)
  const titleCmds = [
    '0 0 0 rg',
    ...titleLines.map(
      (line, idx) => `BT /F2 28 Tf 72 ${heightPt - 240 - idx * 36} Td (${escapePdfText(line)}) Tj ET`,
    ),
    ...subtitleLines.map(
      (line, idx) =>
        `BT /F1 14 Tf 72 ${heightPt - 260 - titleLines.length * 36 - idx * 20} Td (${escapePdfText(line)}) Tj ET`,
    ),
    `BT /F1 13 Tf 72 120 Td (Published by ${escapePdfText(book.authorName || 'Angel OS Creator Studio')}) Tj ET`,
  ].join('\n')
  pages.push({ widthPt, heightPt, contentStream: titleCmds })

  // Page 2: Copyright Page
  const copyCmds = [
    '0 0 0 rg',
    `BT /F2 12 Tf 72 210 Td (${escapePdfText(book.title)}) Tj ET`,
    `BT /F1 10 Tf 72 190 Td (Copyright (c) ${year} ${escapePdfText(book.authorName || 'Angel OS Creator')}. All rights reserved.) Tj ET`,
    'BT /F1 10 Tf 72 170 Td (No part of this publication may be reproduced without written permission.) Tj ET',
    'BT /F1 10 Tf 72 150 Td (Printed on single-sided pages to help prevent marker bleed-through.) Tj ET',
    'BT /F1 9 Tf 72 120 Td (Created with Angel OS KDP Studio — spacesangels.com) Tj ET',
  ].join('\n')
  pages.push({ widthPt, heightPt, contentStream: copyCmds })

  // Page 3: This Book Belongs To
  const belongsCmds = [
    '0 0 0 rg',
    `BT /F2 22 Tf 140 ${heightPt - 300} Td (This Coloring Book Belongs To:) Tj ET`,
    `0.7 w 120 ${heightPt - 360} m ${widthPt - 120} ${heightPt - 360} l S`,
  ].join('\n')
  pages.push({ widthPt, heightPt, contentStream: belongsCmds })

  // Page 4: Blank reverse before first illustration
  pages.push({ widthPt, heightPt, contentStream: '' })

  // Coloring Pages (with safe 54pt margins inside bleed box)
  const margin = 54
  const maxW = widthPt - margin * 2
  const maxH = heightPt - margin * 2

  for (const item of illustrations) {
    if (item.image) {
      const scale = Math.min(maxW / item.image.width, maxH / item.image.height)
      const drawW = Number((item.image.width * scale).toFixed(2))
      const drawH = Number((item.image.height * scale).toFixed(2))
      const x = Number(((widthPt - drawW) / 2).toFixed(2))
      const y = Number(((heightPt - drawH) / 2).toFixed(2))

      pages.push({
        widthPt,
        heightPt,
        image: item.image,
        contentStream: `q ${drawW} 0 0 ${drawH} ${x} ${y} cm /Im1 Do Q`,
      })
    } else {
      pages.push({
        widthPt,
        heightPt,
        contentStream: `0 0 0 rg BT /F1 12 Tf 72 ${heightPt / 2} Td (${escapePdfText(item.title)} — Illustration Pending) Tj ET`,
      })
    }

    if (book.includeBlankBacks) {
      pages.push({ widthPt, heightPt, contentStream: '' })
    }
  }

  return buildPdfBinary(pages)
}

/**
 * Assemble a KDP-ready Full-Wrap Paperback Cover PDF (Back + Spine + Front + 0.125" bleed).
 */
export function assembleKdpCoverPdf(
  book: Pick<KdpBookProject, 'title' | 'subtitle' | 'authorName' | 'blurb' | 'trimWidthIn' | 'trimHeightIn' | 'includeBlankBacks'>,
  designCount: number,
  frontCoverImage?: PdfJpegImage | null,
): Buffer {
  const dims = calculateKdpCoverDimensions({
    designCount,
    includeBlankBacks: book.includeBlankBacks,
    trimWidthIn: book.trimWidthIn,
    trimHeightIn: book.trimHeightIn,
  })

  const bleedPt = dims.bleedIn * PT_PER_INCH
  const trimWPt = book.trimWidthIn * PT_PER_INCH
  const spinePt = dims.spineWidthIn * PT_PER_INCH
  const frontStartX = bleedPt + trimWPt + spinePt
  const frontWidthWithBleed = trimWPt + bleedPt

  const blurbLines = wrapTextLines(book.blurb || book.subtitle || book.title, 48).slice(0, 14)

  const cmds: string[] = [
    // Deep indigo editorial wrap background for back cover & spine
    '0.09 0.10 0.16 rg',
    `0 0 ${dims.fullWidthPt} ${dims.fullHeightPt} re f`,
  ]

  // Front cover image fill (or clean panel if not generated yet)
  if (frontCoverImage) {
    cmds.push(`q ${frontWidthWithBleed.toFixed(2)} 0 0 ${dims.fullHeightPt} ${frontStartX.toFixed(2)} 0 cm /Im1 Do Q`)
  }

  // Front title banner overlay (semi-opaque dark band + crisp white title)
  const titleLines = wrapTextLines(book.title, 22).slice(0, 3)
  cmds.push(
    '0.07 0.08 0.13 rg',
    `${(frontStartX + 36).toFixed(2)} ${(dims.fullHeightPt - 175).toFixed(2)} ${(trimWPt - 72).toFixed(2)} 125 re f`,
    '1 1 1 rg',
    ...titleLines.map(
      (line, idx) =>
        `BT /F2 26 Tf ${(frontStartX + 54).toFixed(2)} ${(dims.fullHeightPt - 90 - idx * 32).toFixed(2)} Td (${escapePdfText(line)}) Tj ET`,
    ),
    `BT /F1 13 Tf ${(frontStartX + 54).toFixed(2)} 64 Td (${escapePdfText(book.authorName || 'Angel OS Creator')}) Tj ET`,
  )

  // Back cover blurb
  cmds.push(
    '0.95 0.96 0.98 rg',
    `BT /F2 18 Tf 64 ${(dims.fullHeightPt - 110).toFixed(2)} Td (${escapePdfText(book.title.slice(0, 40))}) Tj ET`,
    ...blurbLines.map(
      (line, idx) =>
        `BT /F1 11 Tf 64 ${(dims.fullHeightPt - 150 - idx * 18).toFixed(2)} Td (${escapePdfText(line)}) Tj ET`,
    ),
  )

  // KDP Barcode Safe Zone (white box, bottom-right of back cover: 2.0" x 1.2")
  const barcodeW = 144
  const barcodeH = 86
  const barcodeX = bleedPt + trimWPt - barcodeW - 36
  const barcodeY = bleedPt + 36
  cmds.push(
    '1 1 1 rg',
    `${barcodeX.toFixed(2)} ${barcodeY.toFixed(2)} ${barcodeW} ${barcodeH} re f`,
    '0.4 0.4 0.4 rg',
    `BT /F1 8 Tf ${(barcodeX + 24).toFixed(2)} ${(barcodeY + 38).toFixed(2)} Td (KDP ISBN BARCODE ZONE) Tj ET`,
  )

  return buildPdfBinary([
    {
      widthPt: dims.fullWidthPt,
      heightPt: dims.fullHeightPt,
      contentStream: cmds.join('\n'),
      image: frontCoverImage ?? undefined,
    },
  ])
}
