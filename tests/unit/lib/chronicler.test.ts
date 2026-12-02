import { describe, expect, it } from 'vitest'
import {
  CHRONICLE_PRESETS,
  buildLedger,
  buildMapPrompt,
  buildReportPrompt,
  buildTranscriptWindows,
  linkCitations,
  markdownToLexicalReport,
  normalizeChronicleTemplate,
  normalizeTime,
  parseMapResponse,
  resolveReportTimestamps,
  scopeKeyFor,
  withTimestamp,
  type LedgerFactRow,
} from '@/lib/chronicler/chronicler'
import { isJobResponseNoop } from '@/utilities/scheduledJobs'

const row = (o: Partial<LedgerFactRow>): LedgerFactRow => ({
  id: 1, postId: 10, postSlug: 'v', postTitle: 'Video', granularity: 'medium',
  timeKey: '1998', timeSort: '1998-00-00', basis: 'stated', placeName: null, placeSlug: null,
  lat: null, lng: null, entities: [], kind: 'event', fact: 'Something happened here.', quote: null,
  startSec: 30, sourceUrl: 'https://www.youtube.com/watch?v=abc&t=30s', ...o,
})

describe('normalizeTime', () => {
  it('handles day / month / year / decade / junk', () => {
    expect(normalizeTime('1998-6-14')).toEqual({ timeKey: '1998-06-14', timeSort: '1998-06-14', precision: 'day' })
    expect(normalizeTime('1998-06')).toMatchObject({ timeKey: '1998-06', timeSort: '1998-06-00' })
    expect(normalizeTime('1893')).toMatchObject({ timeKey: '1893', precision: 'year' })
    expect(normalizeTime('1890s')).toMatchObject({ timeKey: '1890s', timeSort: '1890-00-00', precision: 'decade' })
    expect(normalizeTime('1998-13-40')).toMatchObject({ timeKey: '1998', precision: 'year' })
    expect(normalizeTime(null).timeKey).toBe('undated')
    expect(normalizeTime('long ago').timeKey).toBe('undated')
  })
  it('scopes', () => {
    expect(scopeKeyFor('1998-06-14', 'year')).toBe('1998')
    expect(scopeKeyFor('1998-06-14', 'decade')).toBe('1990s')
    expect(scopeKeyFor('1998-00-00', 'month')).toBe('1998')
    expect(scopeKeyFor('9999-99-99', 'year')).toBe('undated')
  })
})

describe('parseMapResponse', () => {
  it('normalizes, validates, and drops junk', () => {
    const text = '```json\n' + JSON.stringify({
      facts: [
        { fact: 'Kenneth drove the Clearwater causeway at sunset.', date: '2021-03-05', basis: 'published', place: { name: 'Clearwater, FL', lat: 27.97, lng: -82.8 }, entities: ['Kenneth'], kind: 'personal', startSec: '125.7', quote: 'look at that sunset' },
        { fact: 'short' },
        { fact: 'The fair buildings burned shortly after closing.', date: '1890s', place: { name: 'Chicago', lat: 0, lng: 0 }, kind: 'weird', startSec: -4 },
      ],
    }) + '\n```'
    const facts = parseMapResponse(text)
    expect(facts).toHaveLength(2)
    expect(facts[0]).toMatchObject({ basis: 'published', placeSlug: 'clearwater-fl', lat: 27.97, startSec: 125, kind: 'personal' })
    expect(facts[0].time.timeKey).toBe('2021-03-05')
    expect(facts[1]).toMatchObject({ lat: null, lng: null, kind: 'event', startSec: null, basis: 'stated' })
    expect(facts[1].time.timeKey).toBe('1890s')
  })
  it('never throws on garbage', () => {
    expect(parseMapResponse('not json')).toEqual([])
    expect(parseMapResponse('{"nope":1}')).toEqual([])
  })
  it('caps at maxFacts', () => {
    const facts = Array.from({ length: 30 }, (_, i) => ({ fact: `Distinct fact number ${i} here.` }))
    expect(parseMapResponse(JSON.stringify({ facts }), 8)).toHaveLength(8)
  })
})

describe('transcript windows + prompt', () => {
  it('splits by size and keeps [t=] markers', () => {
    const chunks = Array.from({ length: 10 }, (_, i) => ({ startSec: i * 60, content: 'x'.repeat(100) }))
    const w = buildTranscriptWindows(chunks, 350)
    expect(w.length).toBeGreaterThan(1)
    expect(w[0]).toContain('[t=0]')
    const p = buildMapPrompt({ channelName: 'C', videoTitle: 'V', publishedOn: '2021-01-01', videoUrl: null, transcript: w[0], granularity: 'coarse', lens: 'history' })
    expect(p).toContain('at most 8')
    expect(p).toContain('history lens')
  })
  it('withTimestamp sets t', () => {
    expect(withTimestamp('https://www.youtube.com/watch?v=abc', 61.9)).toBe('https://www.youtube.com/watch?v=abc&t=61s')
    expect(withTimestamp(null, 5)).toBeNull()
  })
})

describe('ledger + citations', () => {
  it('merges duplicate facts within timeKey×place, sorts undated last', () => {
    const ledger = buildLedger([
      row({ id: 1, timeKey: 'undated', timeSort: '9999-99-99', fact: 'Faith matters.' }),
      row({ id: 2, fact: 'The church was rebuilt.', placeSlug: 'tampa', placeName: 'Tampa' }),
      row({ id: 3, postId: 11, fact: 'The church was rebuilt!', placeSlug: 'tampa', placeName: 'Tampa', lat: 27.9, lng: -82.4 }),
    ])
    expect(ledger).toHaveLength(2)
    expect(ledger[0].facts).toHaveLength(1)
    expect(ledger[0].facts[0].sources.map((s) => s.factId)).toEqual([2, 3])
    expect(ledger[0].lat).toBe(27.9)
    expect(ledger[1].timeKey).toBe('undated')
  })
  it('links [F#] markers to scoped footnotes and drops unknown ids', () => {
    const facts = [row({ id: 7 }), row({ id: 9, sourceUrl: 'https://youtu.be/z?t=5s', startSec: 5 })]
    const r = linkCitations('## Title\nA happened [F7]. B too [F9][F7]. C [F999].', facts, '1998')
    expect(r.citedFactIds).toEqual([7, 9])
    expect(r.markdown).toContain('A happened [^1998-1].')
    expect(r.markdown).toContain('[^1998-2][^1998-1]')
    expect(r.markdown).not.toContain('F999')
    expect(r.markdown).toContain('[^1998-2]: [Video @ 0:05](https://youtu.be/z?t=5s)')
  })
})

describe('templates, enhanced report & quietOnNoop', () => {
  it('normalizes templates and presets safely', () => {
    const def = normalizeChronicleTemplate(null)
    expect(def.preset).toBe('trip_memoir')
    expect(def.reportSections.length).toBeGreaterThan(2)

    const hist = normalizeChronicleTemplate({ preset: 'history_dossier', maxFactsPerVideo: 999 })
    expect(hist.lens).toBe('history')
    expect(hist.maxFactsPerVideo).toBe(50)
  })

  it('builds report prompts and converts [t=N] timestamps + markdown to Lexical without h1', () => {
    const prompt = buildReportPrompt({
      channelName: 'Clearwater Cruisin',
      videoTitle: 'Sunset Drive',
      publishedOn: '2026-11-20',
      videoUrl: 'https://www.youtube.com/watch?v=abc',
      transcript: '[t=65] We stopped at the pier.',
      template: CHRONICLE_PRESETS.trip_memoir,
    })
    expect(prompt).toContain('## Key Dialog Moments')
    expect(prompt).toContain('NEVER use a level-1 (#) heading')

    const resolved = resolveReportTimestamps('# Intro\nWe stopped at the pier [t=65].\n### Dialog\n- **Kenneth**: Great view!', 'https://www.youtube.com/watch?v=abc')
    expect(resolved).toContain('[▶ 1:05](https://www.youtube.com/watch?v=abc&t=65s)')

    const lex = markdownToLexicalReport(resolved) as { root: { children: Array<{ type: string; tag?: string }> } }
    const headings = lex.root.children.filter((n) => n.type === 'heading')
    expect(headings.map((h) => h.tag)).toEqual(['h2', 'h3'])
    expect(headings.some((h) => h.tag === 'h1')).toBe(false)
  })

  it('detects zero-work cron ticks for quietOnNoop', () => {
    expect(isJobResponseNoop({ skipped: true })).toBe(true)
    expect(isJobResponseNoop({ noop: true })).toBe(true)
    expect(isJobResponseNoop({ processed: 0, sent: 0 })).toBe(true)
    expect(isJobResponseNoop({ processed: 3, sent: 0 })).toBe(false)
    expect(isJobResponseNoop({ processed: 0, errors: 1 })).toBe(false)
    expect(isJobResponseNoop({ ok: true, message: 'Daily summary compiled' })).toBe(false)
  })
})
