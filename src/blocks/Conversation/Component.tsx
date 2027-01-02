'use client'
import React, { useState, useEffect, useRef } from 'react'
type Site = { tenant: number; owner: number; portal: string }
type Item = { path: string; title: string; excerpt?: string; second?: number; video?: boolean }
type Turn = { question: string; answer: string; items: Item[] }
type Thread = {
  id: string
  title: string
  pinned: boolean
  archived: boolean
  revision: number
  turns: Turn[]
}
type Props = {
  heading?: string | null
  prompts?: string | null
  allowGuests?: boolean | null
  request?: typeof fetch
  base?: string
}
export function Conversation({
  heading,
  prompts,
  allowGuests = true,
  request = fetch,
  base = '',
}: Props) {
  const [site, setSite] = useState<Site>(),
    [q, ask] = useState(''),
    [active, select] = useState<Thread>(),
    [list, show] = useState<Thread[]>(),
    [filter, search] = useState(''),
    [archive, older] = useState(false),
    [busy, lock] = useState(false),
    [error, say] = useState('')
  const last = useRef<HTMLDivElement>(null)
  const call = async (action: string, data: object = {}) => {
    const res = await request('/api/leo/conversations', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...site, ...data, action }),
    })
    if (!res.ok)
      throw Error(
        res.status === 409
          ? 'Reopen your history to refresh this conversation.'
          : res.status === 429
            ? 'Please wait a minute and try again.'
            : 'Unable to continue. Check your sign-in or start a new conversation.',
      )
    return res.json()
  }
  useEffect(() => {
    let live = true
    call('context')
      .then((s) => {
        if (live) setSite(s)
      })
      .catch(() => {
        if (live) say('Portal unavailable. Please reload.')
      })
    return () => {
      live = false
    }
  }, [base])
  async function run(fn: () => Promise<void>) {
    if (busy) return
    lock(true)
    say('')
    try {
      await fn()
    } catch (e) {
      say(e instanceof Error ? e.message : 'Try again')
    } finally {
      lock(false)
    }
  }
  function start() {
    select(undefined)
    show(undefined)
    ask('')
    say('')
  }
  const history = async () => {
    show((await call('list')).threads)
  }
  const submit = (question: string) =>
    run(async () => {
      const v = await call('ask', { question, id: active?.id, revision: active?.revision })
      select({
        pinned: false, archived: false,
        ...active,
        id: v.id,
        revision: v.revision,
        title: active?.title || question,
        turns: [...(active?.turns || []), v.turn],
      })
      ask('')
      show(undefined)
      requestAnimationFrame(() => last.current?.scrollIntoView({ block: 'nearest' }))
    })
  const update = (t: Thread, patch: object, remove = false) =>
    run(async () => {
      await call(remove ? 'delete' : 'change', {
        id: t.id,
        revision: t.revision,
        pinned: t.pinned,
        archived: t.archived,
        ...patch,
      })
      if (active?.id === t.id) select(undefined)
      await history()
    })
  const examples = (prompts || 'Dog park videos\nWhere did I say “Clearwater Beach”?\nLatest posts')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 5)
  return (
    <section
      aria-label="Explore with Leo"
      style={{
        maxWidth: 830,
        margin: '1.5rem auto',
        padding: 18,
        border: '1px solid #8398af66',
        borderRadius: 22,
        background: 'linear-gradient(125deg,#369eae17,#be9b5312)',
        textAlign: 'left',
        overflowWrap: 'anywhere',
      }}
    >
      <style>
        {
          '.leo62 button{border-radius:16px;padding:6px 11px;font-size:14px;border:1px solid #8495a860;cursor:pointer}.leo62 button:hover,.leo62 button:focus-visible{background:#4195a42b}.leo62 button:disabled{opacity:.55}.leo62 input{min-width:0;background:transparent;color:inherit;padding:10px;flex:1}.leo62 summary{cursor:pointer}.leo62 a{text-decoration:underline;text-underline-offset:3px}'
        }
      </style>
      <fieldset disabled={busy} className="leo62" style={{ minWidth: 0, border: 0, padding: 0 }}>
        <small>
          LEO · {site?.portal} · {site?.owner ? 'Private history' : 'Public search · unsaved'}
        </small>
        <h2 style={{ fontWeight: 650, fontSize: 24, margin: '8px 0 15px' }}>
          {heading || 'What would you like to explore?'}
        </h2>
        {site && (site.owner || allowGuests) ? (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void submit(q)
              }}
              style={{
                display: 'flex',
                border: '1px solid #8398af99',
                borderRadius: 24,
                padding: 5,
              }}
            >
              <input
                type="search"
                aria-label="Ask Leo"
                maxLength={180}
                placeholder="Find videos, posts or a phrase you remember…"
                value={q}
                onChange={(e) => ask(e.target.value)}
              />
              <button
                style={{ background: '#135e69', color: 'white' }}
                disabled={q.trim().length < 2}
              >
                {busy ? '…' : 'Ask Leo'}
              </button>
            </form>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
              {!active &&
                examples.map((x) => (
                  <button key={x} onClick={() => submit(x)}>
                    {x}
                  </button>
                ))}
              {!!site.owner && (
                <button onClick={() => (list ? show(undefined) : run(history))}>
                  {list ? 'Close history' : 'History'}
                </button>
              )}
              {active && <button onClick={start}>+ New conversation</button>}
            </div>
            {list && (
              <div style={{ maxHeight: 320, overflowY: 'auto' }}>
                <input
                  aria-label="Search history"
                  placeholder="Search titles"
                  value={filter}
                  onChange={(e) => search(e.target.value)}
                />
                <button onClick={() => older(!archive)}>{archive ? 'Current' : 'Archived'}</button>
                {list
                  .filter(
                    (t) =>
                      t.archived === archive &&
                      t.title.toLowerCase().includes(filter.toLowerCase()),
                  )
                  .map((t) => (
                    <div key={t.id} style={{ padding: 6, borderBottom: '1px solid #8398af44' }}>
                      <button
                        onClick={() =>
                          run(async () => {
                            select(await call('open', { id: t.id }))
                            ask('')
                            show(undefined)
                          })
                        }
                      >
                        {t.pinned ? '★ ' : ''}
                        {t.title}
                      </button>
                      <details>
                        <summary>Manage</summary>
                        <button onClick={() => update(t, { pinned: !t.pinned })}>
                          {t.pinned ? 'Unpin' : 'Pin'}
                        </button>
                        <button
                          onClick={() => {
                            const title = window.prompt('Conversation title', t.title)
                            if (title?.trim()) update(t, { title })
                          }}
                        >
                          Rename
                        </button>
                        <button onClick={() => update(t, { archived: !archive })}>
                          {archive ? 'Restore' : 'Archive'}
                        </button>
                        <button
                          onClick={() => {
                            if (window.confirm('Delete this private conversation?'))
                              update(t, {}, true)
                          }}
                        >
                          Delete
                        </button>
                      </details>
                    </div>
                  ))}
                {!list.length && <p>No previous conversations yet.</p>}
              </div>
            )}
            {active && !list && (
              <div style={{ maxHeight: '55vh', overflowY: 'auto', paddingTop: 12 }}>
                {active.turns.map((t, i) => (
                  <div key={i} ref={i === active.turns.length - 1 ? last : null}>
                    <strong>{t.question}</strong>
                    <p>{t.answer}</p>
                    {t.items.map((item) => (
                      <article
                        key={item.path}
                        style={{ padding: '10px 0', borderBottom: '1px solid #8398af44' }}
                      >
                        <a
                          href={base + item.path}
                          target={base ? '_blank' : undefined}
                          rel="noopener noreferrer"
                        >
                          {item.video ? '▶ ' : ''}
                          {item.title}
                          {item.second != null
                            ? ' · ' +
                              Math.floor(item.second / 60) +
                              ':' +
                              String(item.second % 60).padStart(2, '0')
                            : ''}
                        </a>
                        {item.excerpt && <p style={{ fontSize: 14 }}>…{item.excerpt}…</p>}
                      </article>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </>
        ) : site ? (
          <p>Sign in to this portal to ask Leo.</p>
        ) : null}
        <p role="status">{error}</p>
      </fieldset>
    </section>
  )
}
