'use client'
import { AddMoment, Shelf } from './Moments'
import React, { useEffect, useRef, useState } from 'react'
type Requester = (path: string, init?: RequestInit) => Promise<Response>
type Marker = { post: number; video: string; seconds: number }
type Story = { id: number; slug: string; title: string }
const base = '/api/payload-preferences/'
export function marker(raw: unknown): Marker | null {
  const r = raw as Marker
  if (
    !r ||
    !Number.isSafeInteger(r.post) ||
    r.post < 1 ||
    typeof r.video !== 'string' ||
    !/^[a-zA-Z0-9_-]{11}$/.test(r.video) ||
    !Number.isSafeInteger(r.seconds) ||
    r.seconds < 1 ||
    r.seconds > 604800
  )
    return null
  return { post: r.post, video: r.video, seconds: r.seconds }
}
export function elapsed(value: string) {
  const parts = value.trim().split(':')
  if (parts.length > 3 || parts.some((p, i) => !/^\d+$/.test(p) || (i > 0 && Number(p) >= 60)))
    return 0
  const n = parts.reduce((n, p) => n * 60 + Number(p), 0)
  return n > 0 && n <= 604800 ? n : 0
}
function stamp(n: number) {
  return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0')
}
async function preference(request: Requester, tenant: number, key: string, value?: unknown) {
  if (!Number.isSafeInteger(tenant) || tenant < 1) throw Error()
  const res = await request(base + key + tenant, {
    cache: 'no-store',
    ...(value === undefined
      ? {}
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ value }),
        }),
  })
  if (!res.ok) throw Error()
  const body = await res.json()
  if (value === undefined) return body.value
  if (!body.doc || JSON.stringify(body.doc.value) !== JSON.stringify(value)) throw Error()
  return value
}
export function WatchMemory({
  post,
  video,
  tenant,
  request,
  frame,
  seek,
}: {
  post: number
  video: string
  tenant: number
  request: Requester
  frame: React.RefObject<HTMLIFrameElement | null>
  seek: (v: number) => void
}) {
  const current = useRef(0)
  const [manual, enter] = useState('')
  const [saved, set] = useState<Marker | null>(null)
  const [busy, wait] = useState(false)
  const [status, say] = useState('')
  useEffect(() => {
    const el = frame.current
    const origin = 'https://www.youtube-nocookie.com'
    const listen = () => {
      current.current = 0
      el?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: video }), origin)
    }
    function receive(event: MessageEvent) {
      if (event.origin !== origin || !el?.contentWindow || event.source !== el.contentWindow) return
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data
        if (data?.event === 'infoDelivery' && Number.isFinite(data.info?.currentTime))
          current.current = Math.floor(data.info.currentTime)
      } catch {}
    }
    window.addEventListener('message', receive)
    el?.addEventListener('load', listen)
    listen()
    return () => {
      window.removeEventListener('message', receive)
      el?.removeEventListener('load', listen)
    }
  }, [frame, video])
  async function run(action: 'read' | 'save' | 'clear') {
    wait(true)
    try {
      const seconds = manual.trim() ? elapsed(manual) : current.current
      if (action === 'save' && !marker({ post, video, seconds })) {
        say('Play the video or enter a time such as 12:30.')
        return
      }
      const me = await request('/api/users/me?depth=0', { cache: 'no-store' })
      if (!me.ok || !(await me.json()).user?.id) throw Error()
      const key = 'portal-watch-v1-'
      if (action === 'clear') {
        const latest = marker(await preference(request, tenant, key))
        if (
          !latest ||
          latest.post !== post ||
          latest.video !== video ||
          latest.seconds !== saved?.seconds
        ) {
          set(null)
          say('Position changed. Check again.')
          return
        }
      }
      const v = marker(
        await preference(
          request,
          tenant,
          key,
          action === 'read' ? undefined : action === 'clear' ? {} : { post, video, seconds },
        ),
      )
      const match = v?.post === post && v.video === video ? v : null
      set(match)
      enter('')
      say(
        match
          ? 'Saved at ' + stamp(match.seconds)
          : action === 'clear'
            ? 'Position cleared.'
            : 'No saved position for this video.',
      )
    } catch {
      say('Sign in or retry to check your position.')
    } finally {
      wait(false)
    }
  }
  return (
    <details style={{ marginBlock: 12 }}>
      <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Save or resume video</summary>
      <p>Quick resume replaces the previous position. Save a named moment below to keep more.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
        <button type="button" disabled={busy} onClick={() => run('read')}>
          Check saved position
        </button>
        <input
          aria-label="Optional playback time"
          style={{ width: 150, border: '1px solid #64748b', background: 'transparent', padding: 6 }}
          placeholder="Optional mm:ss"
          value={manual}
          onChange={(e) => enter(e.target.value)}
        />
        <button type="button" disabled={busy} onClick={() => run('save')}>
          {manual.trim() ? 'Save entered time' : 'Save current position'}
        </button>
        {saved && (
          <>
            <button type="button" disabled={busy} onClick={() => seek(saved.seconds)}>
              Resume at {stamp(saved.seconds)}
            </button>
            <button type="button" disabled={busy} onClick={() => run('clear')}>
              Clear position
            </button>
          </>
        )}
      </div>
      <AddMoment
        tenant={tenant}
        request={request}
        point={() => ({ post, video, seconds: manual.trim() ? elapsed(manual) : current.current })}
      />
      <p role="status">{status}</p>
    </details>
  )
}
export const interests = [
  'Reddick',
  'Ocala',
  'Clearwater',
  'Safety Harbor',
  'Flemington',
  'I-75',
  'Dogs',
  'Nature',
  'Music',
  'History',
  'Technology',
]
type Change = { when: number; label: string }
export async function recentChanges(
  request: Requester,
  tenant: number,
  walk: boolean,
  account: number,
) {
  if (
    !Number.isSafeInteger(account) ||
    account <= 0 ||
    !Number.isSafeInteger(tenant) ||
    tenant <= 0
  )
    throw Error()
  const keys = [
    'portal-watch-v1-' + tenant,
    'portal-interest-v1-' + tenant,
    'portal-stories-v1-' + tenant,
  ]
  if (walk && tenant === 5) keys.push('clearwater-walk-v1')
  const events: Change[] = []
  await Promise.all(
    keys.map(async (key, i) => {
      const response = await request(base + key, { cache: 'no-store' })
      if (!response.ok) throw Error()
      const doc = await response.json()
      const when = Date.parse(doc.updatedAt)
      if (!Number.isFinite(when) || doc.key !== key) return
      if (doc.user?.relationTo !== 'users' || Number(doc.user.value) !== account) throw Error()
      const v = doc.value
      const point = marker(v)
      const label =
        i === 0
          ? point
            ? 'Video bookmarked at ' + stamp(point.seconds)
            : 'Video bookmark cleared'
          : i === 1
            ? interests.includes(v?.topic)
              ? 'Interest · ' + v.topic
              : 'Using favorites for suggestions'
            : i === 2
              ? Array.isArray(v)
                ? 'Favorites updated · ' + v.length + ' saved'
                : ''
              : Number.isInteger(v?.completed) && v.completed >= 0 && v.completed <= 3
                ? 'Field walk · ' + v.completed + ' / 3'
                : ''
      if (label) events.push({ when, label })
    }),
  )
  return events.sort((a, b) => b.when - a.when)
}
export function Briefing({
  walk = false,
  tenant,
  request,
  href,
  pick,
}: {
  walk?: boolean
  tenant: number
  request: Requester
  href: (p: Story) => string
  pick: (v: string) => void
}) {
  const [topic, choose] = useState('')
  const [message, say] = useState('')
  const [busy, wait] = useState(false)
  const [last, show] = useState<{ item: Story; time: number }>()
  const [confirmed, setConfirmed] = useState<string>()
  const [changes, remember] = useState<Change[]>()
  async function load(write: boolean) {
    setConfirmed(undefined)
    remember(undefined)
    show(undefined)

    wait(true)
    try {
      const me = await request('/api/users/me?depth=0', { cache: 'no-store' })
      const account = (await me.json()).user?.id
      if (!me.ok || !account) throw Error()
      const data = await preference(
        request,
        tenant,
        'portal-interest-v1-',
        write ? { topic } : undefined,
      )
      const value = interests.includes(data?.topic) ? data.topic : ''
      choose(value)
      pick(value)
      const v = marker(await preference(request, tenant, 'portal-watch-v1-'))
      show(undefined)
      if (v) {
        const res = await request(
          '/api/posts?depth=0&limit=1&select[title]=true&select[slug]=true&select[tenant]=true&where[tenant][equals]=' +
            tenant +
            '&where[id][equals]=' +
            v.post +
            '&where[access][equals]=public&where[_status][equals]=published&where[publishedOn][less_than_equal]=' +
            encodeURIComponent(new Date().toISOString()),
          { cache: 'no-store' },
        )
        if (!res.ok) throw Error()
        const item = (await res.json()).docs?.[0]
        if (
          item?.id === v.post &&
          Number(item.tenant) === tenant &&
          typeof item.title === 'string' &&
          typeof item.slug === 'string' &&
          /^[a-z0-9-]+$/i.test(item.slug)
        )
          show({ item, time: v.seconds })
      }
      const recent = await recentChanges(request, tenant, walk, Number(account)).catch(() => null)
      setConfirmed(value)
      if (recent) remember(recent)
      say(
        (write
          ? value
            ? 'Interest saved.'
            : 'Using saved stories again.'
          : 'Briefing refreshed.') + (recent ? '' : ' Recent changes unavailable.'),
      )
    } catch {
      say('Could not verify your briefing. Retry.')
    } finally {
      wait(false)
    }
  }
  const [open, expand] = useState(false)
  if (!open)
    return (
      <button
        type="button"
        style={{ paddingBlock: 10, textDecoration: 'underline' }}
        onClick={() => {
          expand(true)
          void load(false)
        }}
      >
        Open Guardian briefing
      </button>
    )
  return (
    <div style={{ marginBlock: 10 }}>
      <h3>Welcome back</h3>
      {confirmed !== undefined && (
        <Shelf
          key={tenant + '-' + confirmed}
          topic={confirmed}
          tenant={tenant}
          request={request}
          href={href}
        />
      )}
      {changes &&
        (changes.length ? (
          <section aria-label="Recent changes">
            <p>Latest change per activity · newest first</p>
            <ol style={{ padding: 0, listStyle: 'none' }}>
              {changes.map(({ when, label }) => (
                <li
                  key={label}
                  style={{
                    borderInlineStart: '2px solid currentColor',
                    paddingInlineStart: 12,
                    marginBlock: 10,
                  }}
                >
                  <strong>{label}</strong>
                  <br />
                  <time style={{ fontSize: '0.87em' }} dateTime={new Date(when).toISOString()}>
                    {new Date(when).toLocaleString(undefined, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </time>
                </li>
              ))}
            </ol>
          </section>
        ) : (
          <p>Save a story or bookmark a video to start your timeline.</p>
        ))}
      <button
        type="button"
        disabled={busy}
        style={{ textDecoration: 'underline', paddingBlock: 10 }}
        onClick={() => load(false)}
      >
        Refresh briefing
      </button>
      {last && (
        <p>
          Last video ·{' '}
          <a
            style={{ textDecoration: 'underline' }}
            href={href(last.item) + (href(last.item).includes('?') ? '&' : '?') + 't=' + last.time}
          >
            {last.item.title} · {stamp(last.time)}
          </a>
        </p>
      )}
      <p>
        Choose a topic to guide suggestions in this portal. In private Leo, ask “My Guardian
        briefing”.
      </p>
      <p>Try “Set my interest to Nature” or “Show my video bookmark” in private Leo.</p>
      <label>
        My interest{' '}
        <select
          style={{ padding: 6, background: '#152034', color: 'white' }}
          disabled={busy}
          value={topic}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">Use saved stories</option>
          {interests.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={busy}
        style={{ padding: 8, textDecoration: 'underline' }}
        onClick={() => load(true)}
      >
        Save interest
      </button>
      <p role="status">{message}</p>
    </div>
  )
}
