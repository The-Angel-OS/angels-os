'use client'
import { useState, useRef, useEffect } from 'react'
import { validPolicy, type Policy } from './merchantPlan'
const usd = (n: number) => '$' + (n / 100).toFixed(2)
const input = {
  background: '#15303a',
  border: '1px solid #557d85',
  borderRadius: 9,
  padding: 10,
  minHeight: 44,
  color: '#f2fcff',
  maxWidth: '100%',
}
type Props = {
  origin?: string
  token?: () => string | null | undefined
  question?: string
  space?: string
  channel?: string
  user?: string
}
type Result = {
  site: number
  owner: number
  policy: Policy | null
  revision: string
  lines: string[]
  confirm?: string
  message: string
}
export function MerchantDesk({
  origin = '',
  token,
  question = 'Show merchant desk',
  space,
  channel,
  user,
}: Props) {
  const [data, set] = useState<Result | null>(null),
    [status, say] = useState(''),
    [values, edit] = useState<string[]>(['', '', '', ''])
  const pending = useRef<AbortController | null>(null)
  const session = useRef<string | null | undefined>(undefined)
  useEffect(() => {
    function clear() {
      pending.current?.abort()
      pending.current = null
      set(null)
      say('')
      edit(['', '', '', ''])
    }
    window.addEventListener('nimue:portal', clear)
    window.addEventListener('storage', clear)
    window.addEventListener('pagehide', clear)
    document.addEventListener('visibilitychange', clear)
    return () => {
      pending.current?.abort()
      window.removeEventListener('nimue:portal', clear)
      window.removeEventListener('storage', clear)
      window.removeEventListener('pagehide', clear)
      document.removeEventListener('visibilitychange', clear)
    }
  }, [])
  async function run(action: 'load' | 'save' | 'confirm', policy?: Policy) {
    if (pending.current) return
    const jwt = token?.()
    if (
      (token && (!jwt || !/^https:\/\/([a-z0-9-]+\.)?spacesangels\.com$/.test(origin))) ||
      (!token && origin) ||
      (action !== 'load' && session.current !== jwt)
    ) {
      set(null)
      say('Reopen on your portal.')
      return
    }
    const abort = new AbortController()
    pending.current = abort
    say('Checking…')
    try {
      const response = await fetch(origin + '/api/merchant-desk', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(jwt ? { Authorization: 'JWT ' + jwt } : {}),
        },
        cache: 'no-store',
        redirect: 'error',
        credentials: token ? 'omit' : 'same-origin',
        signal: abort.signal,
        body: JSON.stringify({
          action,
          question,
          space,
          channel,
          policy,
          owner: data?.owner,
          site: data?.site,
          revision: data?.revision,
        }),
      })
      if (!response.ok)
        throw Error(
          response.status === 409
            ? 'Refresh before confirming. The record changed.'
            : 'Check portal access and the requested record.',
        )
      const card: Result = await response.json()
      if (abort.signal.aborted || document.hidden || jwt !== token?.()) return
      if (
        !card ||
        !Array.isArray(card.lines) ||
        (user && String(card.owner) !== user) ||
        (card.policy && !validPolicy(card.policy))
      )
        throw Error('Unexpected dashboard response.')
      session.current = jwt
      set(card)
      say(card.message)
      const p = card.policy
      edit(
        p
          ? [p.target, p.fixed, p.rate, p.reserve].map((n) => (n / 100).toFixed(2))
          : ['', '', '', ''],
      )
    } catch (e) {
      if (!abort.signal.aborted) {
        set(null)
        say(e instanceof Error ? e.message : 'Unable to load.')
      }
    } finally {
      if (pending.current === abort) pending.current = null
    }
  }
  const [target, fixed, rate, reserve] = values.map((v) =>
    /^\d{1,4}(?:\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : NaN,
  )
  const policy = { target, fixed, rate, reserve }
  return (
    <section
      style={{
        borderRadius: 14,
        padding: 16,
        background: '#0e222b',
        color: '#d9f7ed',
        maxHeight: '56vh',
        overflow: 'auto',
        marginBottom: 14,
      }}
    >
      <button type="button" style={input} onClick={() => run('load')}>
        {data ? 'Refresh merchant desk' : 'Open merchant desk · pricing policy'}
      </button>
      <div role="status">{status}</div>
      {data && (
        <>
          <p>
            Portal #{data.site} ·{' '}
            {data.policy ? 'Target ' + usd(data.policy.target) + ' per order' : 'No saved policy'}
          </p>
          {data.confirm && (
            <button type="button" style={input} onClick={() => run('confirm')}>
              Confirm {data.confirm}
            </button>
          )}
          {data.lines.map((line, i) => (
            <p key={i} style={{ margin: '8px 0', borderTop: '1px solid #34525b', paddingTop: 8 }}>
              {line}
            </p>
          ))}
          <details>
            <summary>Set portal targets</summary>
            <p>
              One unit, highest listed US shipping. Enter zero only when appropriate. Changes affect
              estimates only.
            </p>
            {[
              'Target contribution ($)',
              'Fixed fee ($)',
              'Processing rate (%)',
              'Other costs and reserve ($)',
            ].map((name, i) => (
              <label key={name} style={{ display: 'block', marginTop: 8 }}>
                {name}
                <input
                  inputMode="decimal"
                  style={{ ...input, width: '100%' }}
                  value={values[i]}
                  onChange={(e) => edit(values.map((v, j) => (i === j ? e.target.value : v)))}
                />
              </label>
            ))}
            <button
              type="button"
              disabled={!validPolicy(policy)}
              style={{ ...input, marginTop: 8, opacity: validPolicy(policy) ? 1 : 0.5 }}
              onClick={() => run('save', policy)}
            >
              Save portal targets
            </button>
          </details>
          <small>
            Try “Preview product 42 at $24.95”, “Set category 3 to media” or “Label media 17 with
            category 3” in your private Leo chat. Use the IDs shown for your portal.
          </small>
        </>
      )}
    </section>
  )
}
