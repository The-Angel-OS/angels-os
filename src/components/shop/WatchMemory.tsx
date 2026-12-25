'use client'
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
      <p>One position per portal. Saving replaces your previous position on all devices.</p>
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
export function Briefing({
  tenant,
  request,
  href,
  pick,
}: {
  tenant: number
  request: Requester
  href: (p: Story) => string
  pick: (v: string) => void
}) {
  const [topic, choose] = useState('')
  const [message, say] = useState('')
  const [busy, wait] = useState(false)
  const [last, show] = useState<{ item: Story; time: number }>()
  async function load(write: boolean) {
    wait(true)
    try {
      const me = await request('/api/users/me?depth=0', { cache: 'no-store' })
      if (!me.ok || !(await me.json()).user?.id) throw Error()
      const data = await preference(
        request,
        tenant,
        'portal-interest-v1-',
        write ? { topic } : undefined,
      )
      const value = interests.includes(data?.topic) ? data.topic : ''
      choose(value)
      pick(value)
      if (write) {
        say(value ? 'Interest saved.' : 'Using saved stories again.')
        return
      }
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
      say('Briefing refreshed.')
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
