// @vitest-environment jsdom
import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, fireEvent, screen } from '@testing-library/react'
import { PrimerCard } from '../../src/components/PrimerPanel'

const props = {
  space: '10',
  channel: 'dm-9-leo',
  user: '9',
  question: 'Compare my Printify shipping',
  origin: '',
}
const card = {
  kind: 'delivery-price',
  version: 1,
  items: [{ title: 'Example', price: 1411, cost: 1129, rates: [399, 495] }],
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
it('does not render a control for unrelated channels or prompts', () => {
  const view = render(<PrimerCard {...props} channel="general" />)
  expect(view.container.childElementCount).toBe(0)
  view.rerender(<PrimerCard {...props} question="Hello" />)
  expect(view.container.childElementCount).toBe(0)
})
it('loads on request, recalculates locally, and clears on portal change', async () => {
  const fetcher = vi.fn(async () => ({ ok: true, json: async () => card }))
  vi.stubGlobal('fetch', fetcher)
  render(<PrimerCard {...props} />)
  expect(fetcher).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Try a different price'))
  await screen.findByText('$1.17 short', {}, { timeout: 10000 })
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '15.28' } })
  expect(screen.getByText('Break-even')).toBeTruthy()
  fireEvent.change(screen.getByLabelText('US shipping'), { target: { value: '495' } })
  expect(screen.getByText('$0.96 short')).toBeTruthy()
  expect(fetcher).toHaveBeenCalledTimes(1)
  fireEvent(window, new Event('nimue:portal'))
  expect(screen.queryByText('$0.96 short')).toBeNull()
})
it('blocks credentials on unsupported origins', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  render(<PrimerCard {...props} origin="https://example.org" token={() => 'fixture'} />)
  fireEvent.click(screen.getByText('Try a different price'))
  expect(fetcher).not.toHaveBeenCalled()
  expect(screen.getByRole('status').textContent).toContain('manager access')
})

it('builds a draft only after selection and explicit confirmation', async () => {
  const card = {
    version: 1,
    kind: 'photo-day',
    items: [{ id: 12, clock: 'taken', time: '08:30', image: 'data:image/jpeg;base64,YQ==' }],
    total: 1,
    canDraft: true,
  }
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, json: async () => card })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ draft: 23 }) })
  vi.stubGlobal('fetch', fetcher)
  render(<PrimerCard {...props} question="Leo, show me yesterday." />)
  expect(fetcher).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Show my photos'))
  fireEvent.click(await screen.findByLabelText('Photo 12 at 08:30'))
  expect(fetcher).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText('Create draft with 1 photo'))
  await screen.findByText(/Review draft #23/)
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({ action: 'draft', ids: [12] })
})

it('previews a local journal edit without posting activity or changing a saved draft', async () => {
  const item = { clock: 'taken', time: '08:30', image: 'data:image/jpeg;base64,YQ==' }
  const card = {
    version: 1,
    kind: 'photo-day',
    items: [
      { ...item, id: 12 },
      { ...item, id: 15 },
    ],
    total: 2,
    canDraft: true,
    summary: { periods: [2, 0, 0], activity: 9, videos: [] },
  }
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, json: async () => card })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ draft: 25 }) })
  vi.stubGlobal('fetch', fetcher)
  render(<PrimerCard {...props} question="Leo, show my journal for today" />)
  fireEvent.click(screen.getByText('Show my photos'))
  fireEvent.click(await screen.findByLabelText('Photo 12 at 08:30'))
  fireEvent.click(screen.getByLabelText('Photo 15 at 08:30'))
  for (const text of ['Move photo 2 to 1', 'Title it The Pier', 'Replace intro with Dawn.']) {
    fireEvent.change(screen.getByLabelText('Edit request'), { target: { value: text } })
    fireEvent.click(screen.getByText('Apply edit'))
  }
  expect(fetcher).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText('Create draft with 2 photos'))
  await screen.findByText(/Review draft #25/)
  const body = JSON.parse(fetcher.mock.calls[1][1].body)
  expect(body.journal).toEqual({
    order: [15, 12],
    story: { title: 'The Pier', intro: 'Dawn.', stops: [], video: '' },
  })
  expect(body).not.toHaveProperty('summary')
  fireEvent.click(screen.getByText('Refine as a new draft'))
  expect(screen.getByText('Create new draft with 2 photos')).toBeTruthy()
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('shows public portal videos even without a photo selection', async () => {
  const card = {
    kind: 'photo-day',
    version: 1,
    canDraft: false,
    total: 0,
    items: [],
    summary: {
      periods: [0, 0, 0],
      activity: 0,
      videos: [{ id: 'abcdefghijk', title: 'The pier' }],
    },
  }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => card }))
  render(<PrimerCard {...props} question="Show my journal for today" />)
  fireEvent.click(screen.getByText('Show my photos'))
  fireEvent.click(await screen.findByText('Portal videos · 1'))
  expect(screen.getByRole('link').getAttribute('href')).toBe(
    'https://www.youtube.com/watch?v=abcdefghijk',
  )
  expect(screen.queryByText(/Create draft/)).toBeNull()
})

import { TripBook } from '../../src/components/TripBook'
it('records only an explicitly submitted trip and clears it on portal switch', async () => {
  const day = '2026-12-21'
  const book = { day, site: 5, owner: 9, today: 0, month: 0, rows: [] }
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, json: async () => book })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ...book,
        today: 12,
        month: 12,
        rows: [{ key: 't-100-112', start: 100, end: 112, label: 'Test drive', video: null }],
      }),
    })
  vi.stubGlobal('fetch', fetcher)
  render(<TripBook day={day} />)
  expect(fetcher).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Journeys & verified videos'))
  await screen.findByText('0.0 mi this day')
  for (const [label, value] of [
    ['Journey label', 'Test drive'],
    ['Start miles', '10'],
    ['End miles', '11.2'],
  ])
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  expect(fetcher).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByText('Record journey · 1.2 mi'))
  await screen.findByText('1.2 mi this day')
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({
    site: 5,
    owner: 9,
    day,
    vehicle: 'none',
    action: 'trip',
    start: '10',
    end: '11.2',
    label: 'Test drive',
  })
  fireEvent(window, new Event('nimue:portal'))
  expect(screen.queryByText('Test drive')).toBeNull()
})
it('requests location only on tap and releases the watch on portal change', async () => {
  const clearWatch = vi.fn()
  const watchPosition = vi.fn(() => 7)
  vi.stubGlobal('isSecureContext', true)
  const original = Object.getOwnPropertyDescriptor(navigator, 'geolocation')
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { clearWatch, watchPosition },
  })
  try {
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => ({
      ok: true,
      json: async () => ({
        ...JSON.parse(String(init.body)),
        site: 5,
        owner: 9,
        today: 0,
        month: 0,
        rows: [],
      }),
    }))
    vi.stubGlobal('fetch', fetcher)
    render(<TripBook />)
    fireEvent.click(screen.getByText('Journeys & verified videos'))
    const button = await screen.findByText('Start GPS estimate')
    expect(watchPosition).not.toHaveBeenCalled()
    fireEvent.click(button)
    expect(watchPosition).toHaveBeenCalledTimes(1)
    fireEvent(window, new Event('nimue:portal'))
    expect(clearWatch).toHaveBeenCalledWith(7)
    expect(fetcher).toHaveBeenCalledTimes(1)
  } finally {
    if (original) Object.defineProperty(navigator, 'geolocation', original)
    else Reflect.deleteProperty(navigator, 'geolocation')
  }
})

import { JourneyTools } from '../../src/components/JourneyTools'
it('holds conflicting uploads out of confirmation and never claims a file', () => {
  const send = vi.fn()
  render(
    <JourneyTools
      send={send}
      book={{
        owner: 3,
        site: 5,
        day: '2026-12-21',
        rows: [],
        today: 0,
        month: 0,
        review: [
          { id: 12, channel: 'photos', eligible: true, noted: false },
          { id: 18, channel: 'photos', eligible: false, noted: false },
        ],
      }}
    />,
  )
  fireEvent.click(screen.getByText('Acknowledge 1'))
  expect(send).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Confirm · Acknowledge 1'))
  expect(send).toHaveBeenCalledWith('note', { ids: [12] })
})

it('keeps mileage changes behind confirmation and inside the personal channel', async () => {
  const question = 'Log drive Escape from 120 to 132 for Pier'
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => ({
    ok: true,
    json: async () => ({
      day: JSON.parse(String(init.body)).day,
      owner: 9,
      site: 5,
      rows: [],
      today: 0,
      month: 0,
    }),
  }))
  vi.stubGlobal('fetch', fetcher)
  const view = render(<PrimerCard {...props} channel="general" question={question} />)
  expect(view.container.childElementCount).toBe(0)
  view.rerender(<PrimerCard {...props} question={question} />)
  expect(fetcher).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Review mileage request'))
  const confirm = await screen.findByText('Confirm drive')
  expect(fetcher).toHaveBeenCalledTimes(1)
  fireEvent.click(confirm)
  await screen.findByText('Journey saved.')
  expect(JSON.parse(String(fetcher.mock.calls[1][1].body))).toMatchObject({
    owner: 9,
    site: 5,
    vehicle: 'escape',
    label: 'Pier',
    action: 'trip',
  })
})
it('requests thumbnails only for eligible IDs on the current page', () => {
  const send = vi.fn()
  const review = [1, 2, 3, 4, 5].map((id) => ({
    id,
    eligible: id !== 2,
    noted: false,
    channel: 'photos',
  }))
  render(
    <JourneyTools
      book={{ owner: 9, site: 5, rows: [], today: 0, month: 0, day: '2026-12-21', review }}
      send={send}
    />,
  )
  expect(send).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Load private previews'))
  expect(send).toHaveBeenCalledWith('inspect', { ids: [1, 3, 4] })
  fireEvent.click(screen.getByText('Next'))
  fireEvent.click(screen.getByText('Load private previews'))
  expect(send).toHaveBeenLastCalledWith('inspect', { ids: [5] })
})
it('suggests a sequence without saving a draft', async () => {
  const items = [1, 2, 3, 4, 5].map((id) => ({
    id,
    clock: 'taken',
    time: '08:30',
    image: 'data:image/jpeg;base64,YQ==',
  }))
  const fetcher = vi
    .fn()
    .mockResolvedValue({
      ok: true,
      json: async () => ({ kind: 'photo-day', version: 1, canDraft: true, total: 5, items }),
    })
  vi.stubGlobal('fetch', fetcher)
  render(<PrimerCard {...props} question="Show my daily briefing for yesterday" />)
  fireEvent.click(screen.getByText('Show my photos'))
  fireEvent.click(await screen.findByText('Suggest a photo sequence'))
  for (const id of [1, 3, 5])
    expect(screen.getByLabelText('Photo ' + id + ' at 08:30').getAttribute('aria-pressed')).toBe(
      'true',
    )
  expect(fetcher).toHaveBeenCalledTimes(1)
})
it('keeps shipping changes local until an explicit save and isolates the next portal',async()=>{
 const calls:any[]=[]
 const basket={id:125,title:'Test shirt',amount:2695,terms:{rate:300,fixed:30,reserve:100,target:500},cost:1129,shipping:799,current:1411,left:556,floor:2600,proposal:'fixture'}
 const preference={mode:'split',limit:500}
 vi.stubGlobal('fetch',vi.fn(async (_url,init)=>{
  const body=JSON.parse(init.body)
  calls.push(body)
  return {ok:true,json:async()=>({owner:9,site:5,lines:[],revision:'0',policy:null,message:body.action==='remember'?'Preference recorded':'Checked',baskets:[basket],
   preference:body.action==='remember'?preference:undefined,
   delivery:body.action==='quote'?{product:125,proposal:'fixture',code:'dc',checked:'2026-12-22T00:00:00Z',options:[{id:'standard',label:'Standard',cents:535}]}:undefined})}
 }))
 render(<PrimerCard {...props} question="Diagnose my shop" />)
 fireEvent.click(screen.getByText('Open merchant desk · pricing policy'))
 fireEvent.click(await screen.findByText(/Review checkout #125/))
 fireEvent.click(screen.getByText('Buyer preview · Sandbox'))
 fireEvent.click(screen.getByText('Quote Washington DC 20500'))
 fireEvent.change(await screen.findByLabelText(/Shipping policy · preview only/),{target:{value:'split'}})
 expect(screen.getByText(/Buyer total \$27.30/)).toBeTruthy()
 expect(calls.map(x=>x.action)).toEqual(['load','quote'])
 fireEvent.click(screen.getByText('Save my preview preference'))
 await screen.findByText('Preference recorded')
 expect(calls[2]).toMatchObject({action:'remember',site:5,owner:9,preference})
 expect(calls[2]).not.toHaveProperty('destination')
 fireEvent(window,new Event('nimue:portal'))
 expect(screen.queryByText('Save my preview preference')).toBeNull()
})

it('plans provider and venue minutes separately without reserving a slot', () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  const props40 = { ...props, question: 'Plan an event' }
  const view = render(<PrimerCard {...props40} channel="general" />)
  expect(view.container.childElementCount).toBe(0)
  view.rerender(<PrimerCard {...props40} />)
  expect(screen.getByRole('status').textContent).toContain('90 minutes')
  fireEvent.change(screen.getByLabelText('Setup (min)'), { target: { value: '30' } })
  expect(screen.getByRole('status').textContent).toContain('105 minutes')
  fireEvent.click(screen.getByText('Service'))
  expect(screen.getByText(/Provider time/).textContent).toContain('60 minutes')
  fireEvent.click(screen.getByText('Space'))
  fireEvent.change(screen.getByLabelText('Cleanup (min)'), { target: { value: '-1' } })
  expect(screen.getByRole('status').textContent).toContain('whole minutes')
  view.rerender(<PrimerCard {...props40} question="Book this room now" />)
  expect(view.container.childElementCount).toBe(0)
  expect(fetcher).not.toHaveBeenCalled()
})
