'use client'
import React, { useState } from 'react'
import {
  moments,
  mission,
  videoMatches,
  valid,
  type Story,
  type Props,
  type Entry,
  type Point,
} from '@/utilities/videoMoments'
function path(t: number) {
  if (!valid(t)) throw Error()
  return '/api/payload-preferences/portal-moments-v1-' + t
}
async function read({ tenant, request }: Props) {
  const me = await request('/api/users/me?depth=0', { cache: 'no-store' })
  if (!me.ok) throw Error()
  const owner = (await me.json()).user?.id
  if (!valid(owner)) throw Error()
  const r = await request(path(tenant), { cache: 'no-store' })
  if (!r.ok) throw Error()
  const doc = await r.json()
  if (
    doc.value != null &&
    (doc.key !== 'portal-moments-v1-' + tenant ||
      Number(doc.user?.value) !== owner ||
      doc.user?.relationTo !== 'users')
  )
    throw Error()
  return { owner, items: moments(doc.value) }
}
async function write({ tenant, request }: Props, items: Entry[]) {
  const r = await request(path(tenant), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value: moments(items) }),
  })
  if (!r.ok) throw Error()
  const result = await r.json()
  const saved = moments(result.doc?.value)
  if (
    !Array.isArray(result.doc?.value) ||
    saved.length !== items.length ||
    items.some((item, i) => !same(item, saved[i]))
  )
    throw Error()
}
const same = (a: Entry, b: Entry) =>
  a.post === b.post &&
  a.seconds === b.seconds &&
  a.video === b.video &&
  a.name === b.name &&
  a.collection === b.collection
const stamp = (s: number) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
const box = { border: '1px solid #8294aa88', padding: 12, borderRadius: 12, marginBlock: 10 }
const field = {
  padding: 7,
  border: '1px solid #8294aa',
  background: 'transparent',
  borderRadius: 6,
  maxWidth: '100%',
}
export function AddMoment(p: Props & { point: () => Point }) {
  const [name, label] = useState(''),
    [group, choose] = useState('Highlights'),
    [busy, lock] = useState(false),
    [status, say] = useState('')
  async function save() {
    const entry = { ...p.point(), collection: group.trim(), name: name.trim() }
    try {
      moments([entry])
    } catch {
      return say('Enter a name, collection and playback time above zero.')
    }
    lock(true)
    try {
      const { items } = await read(p)
      if (items.length >= 40) return say('Collection limit reached. Remove a moment to make room.')
      if (
        items.some(
          (e) =>
            e.post === entry.post &&
            e.video === entry.video &&
            e.seconds === entry.seconds &&
            e.collection === entry.collection,
        )
      )
        return say('Already saved in this collection.')
      await write(p, [entry, ...items])
      label('')
      say(
        'Saved at ' +
          stamp(entry.seconds) +
          ' in ' +
          entry.collection +
          '. Refresh your briefing to see it.',
      )
    } catch {
      say('Could not verify the save. Check your account briefing.')
    } finally {
      lock(false)
    }
  }
  return (
    <details style={box}>
      <summary>Save a named moment</summary>
      <p>Use the playback time or enter a time above. Keep up to 40 moments per portal.</p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <label>
          Moment
          <br />
          <input
            maxLength={60}
            style={field}
            placeholder="Egret takes flight"
            value={name}
            onChange={(e) => label(e.target.value)}
          />
        </label>
        <label>
          Collection
          <br />
          <input
            maxLength={32}
            style={field}
            value={group}
            onChange={(e) => choose(e.target.value)}
          />
        </label>
        <button
          type="button"
          disabled={busy}
          style={{ textDecoration: 'underline' }}
          onClick={save}
        >
          Save moment
        </button>
      </div>
      <p role="status">{status}</p>
    </details>
  )
}
export function Shelf(p: Props & { href: (item: Story) => string; topic: string }) {
  const [data, set] = useState<{ owner: number; items: Entry[]; posts: Story[] }>(),
    [busy, lock] = useState(false),
    [status, say] = useState(''),
    [filter, choose] = useState(''),
    [remove, confirm] = useState<Entry>()
  async function load(drop?: Entry) {
    lock(true)
    say('')
    confirm(undefined)
    try {
      const { items, owner } = await read(p)
      if (drop) {
        if (data?.owner !== owner || !items.some((i) => same(i, drop))) throw Error()
        await write(
          p,
          items.filter((i) => !same(i, drop)),
        )
      }
      const list = drop ? items.filter((i) => !same(i, drop)) : items
      const ids = [...new Set(list.map((i) => i.post))]
      let posts: Story[] = []
      if (ids.length) {
        const res = await p.request(
          '/api/posts?depth=0&limit=40&select[tenant]=true&select[title]=true&select[slug]=true&select[sourceUrl]=true&where[tenant][equals]=' +
            p.tenant +
            '&where[id][in]=' +
            ids.join(',') +
            '&where[access][equals]=public&where[_status][equals]=published&where[publishedOn][less_than_equal]=' +
            encodeURIComponent(new Date().toISOString()),
          { cache: 'no-store' },
        )
        if (!res.ok) throw Error()
        posts = (await res.json()).docs.filter(
          (d: Story & { tenant: number }) =>
            Number(d.tenant) === p.tenant && typeof d.slug === 'string' && /^[\w-]+$/.test(d.slug),
        )
      }
      set({ items: list, posts, owner })
      choose('')
    } catch {
      set(undefined)
      say('Refresh to check your collections.')
    } finally {
      lock(false)
    }
  }
  const target = p.topic || 'Highlights'
  const count = new Set(
    data?.items
      .filter(
        (i) =>
          i.collection.toLowerCase() === target.toLowerCase() &&
          data.posts.some((d) => videoMatches(d, i)),
      )
      .map((i) => i.post),
  ).size
  return (
    <section style={box} aria-label="Personal collections">
      <strong>Field quest · {target}</strong>
      <p>
        {mission(p.topic)} Save one named moment from each of two videos in “{target}”.
      </p>
      {data && (
        <p>
          {count >= 2 ? 'Quest complete' : count + ' / 2 videos'} · {data.items.length} / 40 saved
        </p>
      )}
      <button
        style={{ textDecoration: 'underline' }}
        disabled={busy}
        type="button"
        onClick={() => load()}
      >
        {data ? 'Refresh collections' : 'Open collections'}
      </button>
      <p role="status">{status}</p>
      {data && data.items.length > 0 && (
        <>
          <label>
            Collection{' '}
            <select
              style={field}
              value={filter}
              onChange={(e) => {
                choose(e.target.value)
                confirm(undefined)
              }}
            >
              <option value="">All collections</option>
              {[...new Set(data.items.map((i) => i.collection))].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          {data.items
            .filter((i) => !filter || i.collection === filter)
            .map((i, index) => {
              const story = data.posts.find((d) => videoMatches(d, i))
              const url = story ? p.href(story) : ''
              return (
                <article key={index} style={box}>
                  <strong>{i.name}</strong> · {i.collection}
                  <br />
                  {story ? (
                    <a
                      style={{ textDecoration: 'underline' }}
                      href={url + (url.includes('?') ? '&' : '?') + 't=' + i.seconds}
                    >
                      Play at {stamp(i.seconds)} · {story.title}
                    </a>
                  ) : (
                    'Video unavailable'
                  )}
                  <div>
                    {remove === i ? (
                      <>
                        <button type="button" disabled={busy} onClick={() => load(i)}>
                          Confirm removal
                        </button>{' '}
                        ·{' '}
                        <button type="button" onClick={() => confirm(undefined)}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button type="button" disabled={busy} onClick={() => confirm(i)}>
                        Remove moment
                      </button>
                    )}
                  </div>
                </article>
              )
            })}
        </>
      )}
    </section>
  )
}
