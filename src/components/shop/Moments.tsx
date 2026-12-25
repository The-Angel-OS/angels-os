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
          <Project
            key={JSON.stringify([p.tenant, data.owner, filter || target, data.items])}
            {...p}
            {...data}
            target={filter || target}
          />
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

type Cut = { post: number; video: string; seconds: number; caption: string }
type Draft = { title: string; shots: Cut[]; finished?: string }
function shotKey(x: Point) {
  return [x.post, x.video, x.seconds].join('/')
}
export function parseProject(value: unknown): Draft | undefined {
  if (value == null) return
  const d = value as Draft
  const safe = (s: string, n: number) =>
    typeof s === 'string' && s.trim() !== '' && s.length <= n && !/[\x00-\x1f]/.test(s)
  if (
    !safe(d.title, 80) ||
    !Array.isArray(d.shots) ||
    d.shots.length < 1 ||
    d.shots.length > 40 ||
    !d.shots.every(
      (x) =>
        x &&
        valid(x.post) &&
        typeof x.video === 'string' &&
        /^[\w-]{11}$/.test(x.video) &&
        Number.isSafeInteger(x.seconds) &&
        x.seconds >= 0 &&
        x.seconds <= 604800 &&
        safe(x.caption, 120),
    ) ||
    new Set(d.shots.map(shotKey)).size !== d.shots.length ||
    (d.finished !== undefined &&
      (typeof d.finished !== 'string' ||
        new Date(d.finished).toISOString() !== d.finished ||
        new Set(d.shots.map((x) => x.post)).size < 2))
  )
    throw Error()
  return d
}
function Project(p: Props & { owner: number; items: Entry[]; posts: Story[]; target: string }) {
  const [d, set] = useState<Draft>(),
    [saved, record] = useState<Draft>(),
    [busy, lock] = useState(false),
    [status, say] = useState('')
  const source = p.items.filter(
    (i) =>
      i.collection.toLowerCase() === p.target.toLowerCase() &&
      p.posts.some((s) => videoMatches(s, i)),
  )
  const available = (x: Cut) => source.some((m) => shotKey(x) === shotKey(m))
  const unused = source.filter((m) => !d?.shots.some((x) => shotKey(x) === shotKey(m)))
  const cut = (m: Entry): Cut => ({
    post: m.post,
    seconds: m.seconds,
    video: m.video,
    caption: m.name,
  })
  const key =
    'portal-cut-v1-' +
    p.tenant +
    '-' +
    Array.from(new TextEncoder().encode(p.target.toLowerCase()), (b) =>
      b.toString(16).padStart(2, '0'),
    ).join('')
  const url = '/api/payload-preferences/' + key
  const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  const count = new Set(d?.shots.filter(available).map((x) => x.post)).size
  const ready = d && d.shots.length > 0 && d.shots.every(available)
  async function run(action: 'open' | 'save' | 'finish') {
    lock(true)
    say('')
    try {
      const me = await read(p)
      if (me.owner !== p.owner || !equal(me.items, p.items)) throw Error()
      const r = await p.request(url, { cache: 'no-store' })
      if (!r.ok) throw Error()
      const doc = await r.json()
      if (
        doc.value != null &&
        (doc.key !== key || doc.user?.relationTo !== 'users' || Number(doc.user.value) !== p.owner)
      )
        throw Error()
      const old = parseProject(doc.value)
      if (action === 'open') {
        record(old)
        set(old ?? { title: p.target, shots: source.map(cut) })
        return
      }
      if (
        !d ||
        !ready ||
        !equal(old, saved) ||
        (action === 'finish' && (count < 2 || !equal(d, old)))
      )
        throw Error()
      const value = parseProject(
        action === 'finish' ? { ...d, finished: new Date().toISOString() } : d,
      )
      const result = await p.request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value }),
      })
      if (!result.ok || !equal((await result.json()).doc?.value, value)) throw Error()
      record(value)
      set(value)
      say('Saved privately.')
    } catch {
      say('Could not verify this draft. Check captions and refresh collections before retrying.')
    } finally {
      lock(false)
    }
  }
  if (!d)
    return (
      <div style={box}>
        <button type="button" disabled={busy} onClick={() => run('open')}>
          Edit video project · {p.target}
        </button>
        <p role="status">{status}</p>
      </div>
    )
  function change(shots: Cut[], title = d!.title) {
    set({ title, shots })
    say('Unsaved edits')
  }
  return (
    <fieldset disabled={busy} style={{ ...box, minWidth: 0 }}>
      <legend>Private video project</legend>
      <p>
        {count < 2
          ? '1 · Collect two different videos'
          : !equal(d, saved)
            ? '2 · Arrange and save'
            : !d.finished
              ? '3 · Review and finish'
              : 'Finished ' + new Date(d.finished).toLocaleDateString()}
      </p>
      {saved?.finished && !d.finished && <p>Saving a revision reopens this quest.</p>}
      <input
        aria-label="Project title"
        style={field}
        value={d.title}
        maxLength={80}
        onChange={(e) => change(d.shots, e.target.value)}
      />
      {d.shots.map((x, i) => (
        <div key={shotKey(x)} style={box}>
          <p>
            {i + 1} ·{' '}
            {available(x)
              ? stamp(x.seconds) + ' · ' + p.posts.find((s) => s.id === x.post)?.title
              : 'Source unavailable. Remove to continue.'}
          </p>
          <input
            aria-label={'Caption ' + (i + 1)}
            style={field}
            value={x.caption}
            maxLength={120}
            onChange={(e) =>
              change(d.shots.map((s, j) => (i === j ? { ...s, caption: e.target.value } : s)))
            }
          />
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={!i}
              onClick={() => {
                const a = d.shots.slice()
                a.splice(i, 1)
                a.splice(i - 1, 0, x)
                change(a)
              }}
            >
              Move up
            </button>
            <button type="button" onClick={() => change(d.shots.filter((s) => s !== x))}>
              Remove from draft
            </button>
          </div>
        </div>
      ))}
      {unused.map((x) => (
        <div key={shotKey(x)}>
          <button type="button" onClick={() => change([...d.shots, cut(x)])}>
            + {x.name}
          </button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <button type="button" disabled={!ready || equal(d, saved)} onClick={() => run('save')}>
          Save draft
        </button>
        <button
          type="button"
          disabled={!ready || !!d.finished || count < 2 || !equal(d, saved)}
          onClick={() => run('finish')}
        >
          Finish quest
        </button>
      </div>
      <p role="status">{status}</p>
      {ready && equal(d, saved) && (
        <label>
          Post text · select to copy. Nothing publishes automatically.
          <textarea
            style={{ width: '100%' }}
            aria-label="Post text"
            readOnly
            rows={6}
            onFocus={(e) => e.target.select()}
            value={[
              d.title,
              ...d.shots.map(
                (x) => x.caption + '\nhttps://youtu.be/' + x.video + '?t=' + x.seconds,
              ),
            ].join('\n\n')}
          />
        </label>
      )}
    </fieldset>
  )
}
