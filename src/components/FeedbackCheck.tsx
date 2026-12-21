'use client'
import { useState } from 'react'
export function FeedbackCheck() {
  const [result, set] = useState(''),
    [busy, wait] = useState(false)
  async function verify() {
    wait(true)
    try {
      const samples = [{ consent: false }, { consent: true }, { consent: true, kind: 'private' }]
      const status = []
      for (const sample of samples) {
        const r = await fetch('/api/guardian/engagement?preview=1', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'omit',
          cache: 'no-store',
          redirect: 'error',
          referrerPolicy: 'no-referrer',
          body: JSON.stringify({
            kind: 'story',
            source: 'direct',
            seconds: 5,
            depth: 25,
            exit: false,
            ...sample,
          }),
        })
        status.push(r.status)
      }
      set(
        status.join(',') === '400,204,400'
          ? 'Passed · consent and category rules enforced. No events saved.'
          : status.includes(403)
            ? 'Blocked by privacy or origin controls.'
            : 'Check collector · responses ' + status.join(', '),
      )
    } catch {
      set('Collector unreachable.')
    } finally {
      wait(false)
    }
  }
  return (
    <div className="my-3 rounded border p-3">
      <p>
        Test the collector using sample requests. This checks validation only. It does not change
        your consent or save measurements.
      </p>
      <button
        type="button"
        className="my-2 rounded border px-3 py-2"
        disabled={busy}
        onClick={verify}
      >
        {busy ? 'Checking…' : 'Test feedback validation'}
      </button>
      <p role="status">{result}</p>
    </div>
  )
}
