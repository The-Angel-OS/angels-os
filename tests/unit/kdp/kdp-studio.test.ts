import { describe, it, expect } from 'vitest'
import {
  KDP_NICHE_PRESETS,
  assembleKdpCoverPdf,
  assembleKdpInteriorPdf,
  buildColoringPagePrompt,
  calculateKdpCoverDimensions,
} from '@/lib/kdp/kdpStudio'

describe('Sprint J — Angel OS KDP & Coloring Book Studio', () => {
  it('calculates exact KDP spine width and full-wrap cover dimensions with 0.125" bleed', () => {
    const dims = calculateKdpCoverDimensions({
      designCount: 40,
      includeBlankBacks: true,
      trimWidthIn: 8.5,
      trimHeightIn: 11,
      paperType: 'white',
    })

    // 4 front matter + 40 * 2 = 84 pages
    expect(dims.totalInteriorPages).toBe(84)
    expect(dims.spineWidthIn).toBeCloseTo(84 * 0.002252, 4)
    expect(dims.fullWidthIn).toBeCloseTo(8.5 * 2 + dims.spineWidthIn + 0.25, 4)
    expect(dims.fullHeightIn).toBe(11.25)
  })

  it('enforces minimum 24 pages for small KDP prototypes', () => {
    const dims = calculateKdpCoverDimensions({ designCount: 4, includeBlankBacks: true })
    expect(dims.totalInteriorPages).toBe(24)
  })

  it('generates strict black-and-white line-art prompts', () => {
    const prompt = buildColoringPagePrompt('A cozy cottage', KDP_NICHE_PRESETS[0]!.styleGuide)
    expect(prompt).toContain('#FFFFFF')
    expect(prompt).toContain('zero grayscale shading')
    expect(prompt).toContain('A cozy cottage')
  })

  it('assembles valid PDF 1.4 binaries for both KDP Interior and Full-Wrap Cover', () => {
    const interior = assembleKdpInteriorPdf(
      {
        title: 'Cozy Cottagecore Coloring Book',
        subtitle: 'Relaxing Single-Sided Designs',
        authorName: 'Angel OS Studio',
        trimWidthIn: 8.5,
        trimHeightIn: 11,
        includeBlankBacks: true,
      },
      [
        { title: 'Page 1', image: null },
        { title: 'Page 2', image: null },
      ],
    )
    const interiorStr = interior.toString('latin1')
    expect(interiorStr.startsWith('%PDF-1.4')).toBe(true)
    expect(interiorStr).toContain('/Count 8') // 4 front matter + 2 designs * 2
    expect(interiorStr).toContain('This Coloring Book Belongs To:')
    expect(interiorStr.trimEnd().endsWith('%%EOF')).toBe(true)

    const cover = assembleKdpCoverPdf(
      {
        title: 'Cozy Cottagecore Coloring Book',
        subtitle: 'Relaxing Single-Sided Designs',
        authorName: 'Angel OS Studio',
        blurb: 'Unwind with charming hand-drawn cottagecore scenes.',
        trimWidthIn: 8.5,
        trimHeightIn: 11,
        includeBlankBacks: true,
      },
      40,
      null,
    )
    const coverStr = cover.toString('latin1')
    expect(coverStr.startsWith('%PDF-1.4')).toBe(true)
    expect(coverStr).toContain('KDP ISBN BARCODE ZONE')
    expect(coverStr.trimEnd().endsWith('%%EOF')).toBe(true)
  })
})
