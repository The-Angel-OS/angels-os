import { useState } from 'react'
type Task = { count?: number; task: string; evidence: string; path: string }
export function GuardianInbox({
  items,
  origin,
  scope,
  mobile,
  focus,
}: {
  items: Task[]
  origin: string
  scope: string
  mobile: boolean
  focus: (text: string) => void
}) {
  const [tick, refresh] = useState(0)
  const [message, say] = useState('')
  const [review, choose] = useState<string>()
  const tasks = items.filter((i) => i.count)
  function key(i: Task) {
    return (
      'review.v1.' + JSON.stringify([scope, i.task, i.count, new Date().toISOString().slice(0, 10)])
    )
  }
  function done(i: Task) {
    try {
      return localStorage.getItem(key(i)) === '1'
    } catch {
      return false
    }
  }
  function toggle(i: Task) {
    try {
      if (done(i)) localStorage.removeItem(key(i))
      else localStorage.setItem(key(i), '1')
      refresh(tick + 1)
      choose(undefined)
    } catch {
      say('Cannot save progress on this device.')
    }
  }
  return (
    <details style={{ marginBlock: 10 }}>
      <summary style={{ cursor: 'pointer' }}>
        Guardian inbox · {tasks.filter((i) => !done(i)).length} to review
      </summary>
      <p>
        Checks are personal to this device and portal. They reopen tomorrow (UTC) or when the count
        changes. Reviewing never changes the underlying records.
      </p>
      {tasks.map((i) => (
        <article key={i.task} style={{ borderTop: '1px solid #7896aa66', paddingBlock: 10 }}>
          <strong>{i.task}</strong>
          <p>
            {i.count} · {i.evidence}
          </p>
          <a
            style={{ color: '#77ddff' }}
            href={origin + '/dashboard/' + i.path}
            target={mobile ? '_blank' : undefined}
            rel="noopener noreferrer"
          >
            Inspect ↗
          </a>{' '}
          <button type="button" onClick={() => focus(i.task)}>
            Preview reminder
          </button>{' '}
          {review === i.task ? (
            <>
              <button type="button" onClick={() => toggle(i)}>
                Confirm reviewed
              </button>{' '}
              <button type="button" onClick={() => choose(undefined)}>
                Keep open
              </button>
            </>
          ) : (
            <button type="button" onClick={() => (done(i) ? toggle(i) : choose(i.task))}>
              {done(i) ? 'Reviewed · Undo' : 'Mark reviewed'}
            </button>
          )}
        </article>
      ))}
      <p role="status">{message}</p>
    </details>
  )
}
