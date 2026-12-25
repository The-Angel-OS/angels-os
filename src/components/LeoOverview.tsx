'use client'
import { GuardianInbox } from './GuardianInbox'
import { useState, useEffect, useRef } from 'react'

type Props = {
  topic?: 'publishing' | 'media'
  user: string
  space?: string
  channel?: string
  origin?: string
  token?: () => string | null | undefined
}
type Brief = {
  name: string
  user: number
  checked: string
  body: string | null
  revision: string | null
  pending: number
  operations: null | {
    rooms: number
    drafts: number
    orders: number
    uploads: number
    uncovered?: number
    undescribed?: number
  }
}
export function LeoOverview({ topic, user, space, channel, origin = '', token }: Props) {
  const [brief, show] = useState<Brief>(),
    [draft, write] = useState(''),
    [proposal, preview] = useState<'save' | 'forget'>()
  const [status, say] = useState(''),
    [busy, wait] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => {
    function clear() {
      request.current?.abort()
      show(undefined)
      write('')
      preview(undefined)
      say('')
      wait(false)
    }
    const hidden = () => {
      if (document.hidden) clear()
    }
    window.addEventListener('nimue:portal', clear)
    window.addEventListener('pagehide', clear)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      request.current?.abort()
      window.removeEventListener('nimue:portal', clear)
      window.removeEventListener('pagehide', clear)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [user, space, channel, origin])
  async function submit(action: 'save' | 'forget' | 'load') {
    if (busy || (action !== 'load' && (!brief || proposal !== action))) return
    const c = new AbortController()
    request.current = c
    wait(true)
    say('')
    try {
      const jwt = token?.()
      if (
        token
          ? !jwt || !/^https:\/\/(?:[a-z0-9-]+\.)?spacesangels\.com$/i.test(origin)
          : origin !== ''
      )
        throw Error()
      const response = await fetch(origin + '/api/portal-focus', {
        method: 'POST',
        redirect: 'error',
        cache: 'no-store',
        credentials: token ? 'omit' : 'same-origin',
        signal: c.signal,
        headers: {
          'Content-Type': 'application/json',
          ...(jwt ? { Authorization: 'JWT ' + jwt } : {}),
        },
        body: JSON.stringify({
          action,
          user: Number(user),
          space: space ? Number(space) : undefined,
          channel,
          ...(action === 'load' ? {} : { revision: brief?.revision }),
          ...(action === 'save' ? { body: draft.trim() } : {}),
        }),
      })
      const result = await response.json()
      if (c.signal.aborted || token?.() !== jwt) return
      if (response.status === 409) {
        preview(undefined)
        say('Focus changed elsewhere. Refresh before editing.')
        return
      }
      if (!response.ok) throw Error()
      if (action === 'load') {
        if (result.user !== Number(user)) throw Error()
        show(result)
        write(result.body ?? '')
      } else if (brief) {
        const body = action === 'save' ? draft.trim() : null
        show({ ...brief, body, revision: result.revision })
        write(body ?? '')
        say(body ? 'Focus saved for this portal.' : 'Focus cleared for future conversations.')
      }
      preview(undefined)
    } catch {
      if (!c.signal.aborted) {
        show(undefined)
        preview(undefined)
        write('')
        say('Overview unavailable. Check your portal and sign-in.')
      }
    } finally {
      if (!c.signal.aborted) wait(false)
    }
  }
  const ops = brief?.operations
  const links: [string, number, string][] = [
    ['Pending file reviews', brief?.pending ?? 0, 'my-nimue#credit-history'],
  ]
  if (ops)
    links.push(
      ['Room blocks · next 7 days', ops.rooms, 'admin/bookings'],
      ['Draft posts', ops.drafts, 'posts'],
      ['New media · 24 hours', ops.uploads, 'media'],
      ['Processing orders', ops.orders, 'orders'],
    )
  const suggestions = [
    {
      count: brief?.pending,
      task: 'Check pending file reviews',
      evidence: 'pending file reviews',
      path: 'my-nimue#credit-history',
    },
    {
      count: ops?.uncovered,
      task: 'Choose cover art for drafts',
      evidence: 'drafts without a hero or sharing image',
      path: 'posts',
      topic: 'publishing',
    },
    {
      count: ops?.undescribed,
      task: 'Review image descriptions',
      evidence: 'images added in 24 hours with blank alt text',
      path: 'media',
      topic: 'media',
    },
    {
      count: ops?.orders,
      task: 'Check order progress',
      evidence: 'orders in processing',
      path: 'orders',
    },
    {
      count: ops?.rooms,
      task: 'Check setup and cleanup times',
      evidence: 'room blocks over the next seven days',
      path: 'admin/bookings',
    },
    {
      count: ops?.drafts,
      task: 'Review drafts before publishing',
      evidence: 'draft posts',
      path: 'posts',
      topic: 'publishing',
    },
    {
      count: ops?.uploads,
      task: 'Inspect recent uploads',
      evidence: 'media items added in 24 hours',
      path: 'media',
      topic: 'media',
    },
  ]
  const suggestion = suggestions.find((s) => (!topic || s.topic === topic) && s.count)
  return (
    <fieldset
      className="leo-portal-review"
      aria-label="Leo portal overview"
      disabled={busy}
      style={{
        padding: 12,
        border: '1px solid #7799aa77',
        borderRadius: 12,
        minWidth: 0,
        maxHeight: '52vh',
        overflowY: 'auto',
        flexShrink: 0,
      }}
    >
      <style>
        {
          '.leo-portal-review a{color:#78cfff}.leo-portal-review button{border:1px solid #6584a2;padding:8px 12px;border-radius:10px;background:#18314c;color:#eef7ff;min-height:44px;cursor:pointer}.leo-portal-review button:disabled{opacity:.6}'
        }
      </style>
      <button
        type="button"
        style={{ minHeight: 44, textDecoration: 'underline' }}
        onClick={() => void submit('load')}
      >
        {brief ? 'Refresh overview' : topic ? 'Review ' + topic : 'Open portal overview'}
      </button>
      <p role="status">{busy ? 'Checking…' : status}</p>
      {brief && (
        <>
          <strong>{brief.name}</strong>
          <p>Portal and database responded · {new Date(brief.checked).toLocaleString()}</p>
          {!topic&&<GuardianInbox
            items={suggestions}
            origin={origin}
            scope={JSON.stringify([origin || window.location.host, user, brief.name])}
            mobile={!!token}
            focus={(task) => {
              write(task + ' on ' + brief.name)
              preview('save')
              say('')
            }}
          />}
          {suggestion ? (
            <section
              aria-label="Suggested review"
              style={{ padding: 12, borderLeft: '3px solid #38bfa1', marginBlock: 10 }}
            >
              <strong>{suggestion.task}</strong>
              <p>
                Based on {suggestion.count} · {suggestion.evidence}
              </p>
              <a
                href={origin + '/dashboard/' + suggestion.path}
                target={token ? '_blank' : undefined}
                rel="noopener noreferrer"
              >
                Open for review ↗
              </a>{' '}
              <button
                type="button"
                style={{ minHeight: 44, textDecoration: 'underline' }}
                onClick={() => {
                  write(suggestion.task + ' on ' + brief.name)
                  preview('save')
                  say('')
                }}
              >
                Preview as focus
              </button>
            </section>
          ) : (
            <p>
              {topic && !ops
                ? 'This review requires portal manager access.'
                : 'No matching items in this check.'}
            </p>
          )}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit,minmax(min(150px,100%),1fr))',
              gap: 7,
            }}
          >
            {links.map(([label, count, path]) => (
              <div key={path} style={{ display: 'grid', gap: 4 }}>
                <a
                  style={{ padding: 9, borderRadius: 8, border: '1px solid #7799aa88' }}
                  href={origin + '/dashboard/' + path}
                  target={token ? '_blank' : undefined}
                  rel="noopener noreferrer"
                >
                  <strong>{count}</strong> · {label} ↗
                </a>
                <button
                  type="button"
                  aria-label={'Focus on ' + label}
                  style={{ minHeight: 40, textDecoration: 'underline' }}
                  onClick={() => {
                    write('Review ' + label.toLowerCase() + ' on ' + brief.name)
                    preview('save')
                    say('')
                  }}
                >
                  Set as focus
                </button>
              </div>
            ))}
          </div>
          {ops && (
            <a
              href={origin + '/dashboard/admin/site-log'}
              target={token ? '_blank' : undefined}
              rel="noopener noreferrer"
            >
              Open site log ↗
            </a>
          )}
          <p style={{ overflowWrap: 'anywhere' }}>Current focus · {brief.body || 'None saved'}</p>
          <label>
            Private portal focus
            <textarea
              maxLength={280}
              style={{ width: '100%', padding: 8, color: '#fff', background: '#102834' }}
              value={draft}
              onChange={(e) => {
                write(e.target.value)
                preview(undefined)
                say('')
              }}
            />
          </label>
          <p>
            Leo can use this note in future private chats here. Keep secrets out. Clearing it leaves
            prior messages intact.
          </p>
          {proposal ? (
            <div>
              <p style={{ overflowWrap: 'anywhere' }}>
                {proposal === 'save'
                  ? 'Save on ' + brief.name + ' · ' + draft.trim()
                  : 'Forget the saved focus on ' + brief.name + '?'}
              </p>
              <button type="button" onClick={() => void submit(proposal)}>
                Confirm {proposal}
              </button>{' '}
              ·{' '}
              <button type="button" onClick={() => preview(undefined)}>
                Cancel
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                disabled={!draft.trim() || draft.trim() === brief.body}
                onClick={() => preview('save')}
              >
                Preview focus
              </button>
              {brief.revision && (
                <>
                  {' '}
                  ·{' '}
                  <button type="button" onClick={() => preview('forget')}>
                    Forget focus
                  </button>
                </>
              )}
            </>
          )}
        </>
      )}
    </fieldset>
  )
}
