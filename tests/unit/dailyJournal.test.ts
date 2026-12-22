import { it, expect, vi } from 'vitest'
import { blankStory, refine, readStory, readSummary, videoId } from '../../src/components/journal'
import { dayIntent } from '../../src/components/photoDay'
import { summaryForDay, journalLayout } from '../../src/services/daySummary'
const { query } = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('@/services/guardianTurn', () => ({ pool: () => ({ query }) }))
it('recognizes journal questions, with no save or publish instruction', () => {
  expect(dayIntent('Leo, show me my daily journal for yesterday.')).toBe('yesterday')
  expect(dayIntent('open today’s journal')).toBe('today')
  expect(dayIntent('publish my journal')).toBeUndefined()
})
it('limits local edits to the selection and keeps revisions immutable', () => {
  const ids = [8, 4, 3],
    story = blankStory()
  expect(refine('Move photo 3 to 1', story, ids)?.ids).toEqual([3, 8, 4])
  expect(refine('Move photo 6 to 1', story, ids)).toBeNull()
  expect(refine('publish draft', story, ids)).toBeNull()
  expect(refine('reverse photos', story, ids)?.ids).toEqual([3, 4, 8])
  expect(ids).toEqual([8, 4, 3])
  const next = refine('Title it A day out', story, ids)!.story
  const withStop = refine('Add stop The pier', next, ids)!.story
  expect(withStop.title).toBe('A day out')
  expect(withStop.stops).toEqual(['The pier'])
  expect(story).toEqual(blankStory())
})
it('only permits canonical YouTube links, bounded stops and plain text', () => {
  for (const url of [
    'http://youtu.be/abcdefghijk',
    'https://youtu.be.example.com/abcdefghijk',
    'https://user@youtu.be/abcdefghijk',
    'https://youtu.be/not-id',
    'javascript:alert(1)',
  ])
    expect(videoId(url)).toBe('')
  expect(readStory({ ...blankStory(), stops: Array(13).fill('stop') })).toBeNull()
  expect(readStory({ ...blankStory(), intro: 'x'.repeat(2001) })).toBeNull()
  const story = readStory({
    ...blankStory(),
    intro: '<script>test</script>',
    stops: ['Pier', 'Park'],
    video: 'https://youtu.be/abcdefghijk?si=ignored',
  })!
  const layout = journalLayout(story, [9, 7])
  expect(layout.map((b) => b.blockType)).toEqual(['content', 'video', 'mediaBlock', 'mediaBlock'])
  expect(layout[1]).toMatchObject({ videoUrl: 'https://www.youtube.com/watch?v=abcdefghijk' })
  expect(JSON.stringify(layout[0])).toContain('Pier → Park')
  expect(JSON.stringify(layout[0])).toContain('"text":"<script>test</script>"')
})
it('limits counts to the owner and deduplicates public videos without returning raw URLs', async () => {
  query
    .mockResolvedValueOnce({
      rows: [{ activity: 8, trips: 2, tenths: 48, receipts: 1, linked: 1 }],
    })
    .mockResolvedValueOnce({
      rows: [
        { source_url: 'https://youtu.be/abcdefghijk', title: 'Walk' },
        { source_url: 'https://www.youtube.com/watch?v=abcdefghijk', title: 'Duplicate' },
        { source_url: 'https://example.org/', title: 'Other' },
      ],
    })
  const result = await summaryForDay({} as never, 5, 9, 42, '2026-11-01', 'America/New_York', [
    { time: '11:59' },
    { time: '12:00' },
    { time: '18:00' },
  ])
  expect(query.mock.calls[0][1]).toEqual([5, 9, 42, '2026-11-01', 'America/New_York'])
  expect(query.mock.calls[1][0]).toContain("access='public'")
  expect(query.mock.calls[1][0]).toContain("_status='published'")
  expect(readSummary(result)).toEqual({
    activity: 8,
    trips: 2,
    tenths: 48,
    receipts: 1,
    linked: 1,
    periods: [1, 1, 1],
    videos: [{ id: 'abcdefghijk', title: 'Walk' }],
  })
  expect(readSummary({ ...result, activity: -1 })).toBeNull()
})
