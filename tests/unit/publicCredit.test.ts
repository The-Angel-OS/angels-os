import { expect, it } from 'vitest'
import { creditLine, publicCredit, publishCredits, workCredit } from '@/utilities/publicCredit'

it('uses a public byline without renaming other authors or changing account identifiers', () => {
  expect(publicCredit('Kenneth Courtney')).toBe('Clearwater Cruisin')
  expect(publicCredit('Kenneth Courtney Jr')).toBe('Kenneth Courtney Jr')
  expect(workCredit('Kenneth.Courtney@gmail.com')).toBe('clearwatercruisin@gmail.com')
  expect(workCredit('kenneth.courtney@example.org')).toBe('kenneth.courtney@example.org')
  expect(creditLine('Written by Kenneth Courtney — 27 July')).toBe('Written by Clearwater Cruisin — 27 July')
  expect(creditLine('I met Kenneth Courtney.')).toBe('I met Kenneth Courtney.')
})
it('preserves private content and full source transcripts', async () => {
  const node = {type:'text', text:'Kenneth Courtney, Captain'}
  const transcript = {blockType:'transcript', fullText:node.text, segments:[{text:node.text,start:5}]}
  const data = {_status:'published', access:'private',layout:[transcript,
    {blockType:'content',columns:[{richText:{root:{children:[node]}}}]}]}
  await publishCredits({data} as any)
  expect(node.text).toBe('Kenneth Courtney, Captain')
  data.access='public'
  await publishCredits({data} as any)
  expect(node.text).toBe('Clearwater Cruisin, Captain')
  expect(transcript.fullText).toBe('Kenneth Courtney, Captain')
  expect(transcript.segments[0]).toEqual({text:'Kenneth Courtney, Captain',start:5})
})
