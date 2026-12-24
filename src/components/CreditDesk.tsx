'use client'
import { useState } from 'react'
type Row = {
  id: string
  owner_id: number
  media_id: number
  requested_at: string
  reviewer_id?: number
  reviewed_at?: string
  outcome?: string
}
async function post(data: unknown) {
  const result = await fetch('/api/credit-review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    cache: 'no-store',
    redirect: 'error',
  })
  if (!result.ok)
    throw Error(
      result.status === 409
        ? 'Evidence incomplete, conflicting or already reviewed. Refresh and check the original records.'
        : 'Review unavailable. Check portal access.',
    )
  return result.json()
}
export function SubmitReview({ files, consent }: { files: number[]; consent: boolean }) {
  const [busy, set] = useState(false),
    [note, say] = useState('')
  return (
    <div>
      <p>
        Only your account ID, file IDs and request time go to this portal’s review queue. Up to 100
        files at once.
      </p>
      <button
        type="button"
        className="underline py-2"
        disabled={busy || !consent || !files.length || files.length > 100}
        onClick={async () => {
          set(true)
          say('')
          try {
            await post({ action: 'request', files, consent })
            say(
              'Request recorded. Refresh review history below. Duplicate requests stay under the original entry.',
            )
          } catch (e) {
            say(e instanceof Error ? e.message : 'Check your connection.')
          } finally {
            set(false)
          }
        }}
      >
        Submit for administrator review
      </button>
      <p aria-live="polite">{note}</p>
    </div>
  )
}
export function CreditDesk() {
  const [data, show] = useState<{ rows: Row[]; more: boolean; admin: boolean; user: number }>(),
    [offset, page] = useState(0),
    [busy, set] = useState(false),
    [note, say] = useState('')
  const [choice, choose] = useState<{ request: string; outcome: string }>()
  async function load(start: number, review?: typeof choice) {
    set(true)
    say('')
    choose(undefined)
    try {
      if (review) await post({ action: 'review', ...review })
      show(await post({ action: 'list', offset: start }))
      page(start)
    } catch (e) {
      show(undefined)
      say(e instanceof Error ? e.message : 'Check your connection.')
    } finally {
      set(false)
    }
  }
  return (
    <fieldset id="credit-history" className="rounded-xl border p-4 space-y-2" disabled={busy}>
      <legend>Ownership review history</legend>
      <button type="button" className="underline" onClick={() => void load(0)}>
        {data ? 'Refresh review history' : 'Open review history'}
      </button>
      <p aria-live="polite">{busy ? 'Checking…' : note}</p>
      {data?.admin && (
        <p>
          Portal queue · Verify identity and original records independently. Findings are final and
          do not change ownership. Another administrator must review your own requests.
        </p>
      )}
      {data && !data.rows.length && <p>No requests on this page.</p>}
      {data?.rows.map((r) => (
        <article className="border-t py-3" key={r.id}>
          <p>
            Media #{r.media_id} · Requested by #{r.owner_id} ·{' '}
            {new Date(r.requested_at).toLocaleString()}
          </p>
          {r.outcome ? (
            <p>
              {r.outcome} · Reviewer #{r.reviewer_id} · {new Date(r.reviewed_at!).toLocaleString()}
            </p>
          ) : (
            <p>Pending</p>
          )}
          {data.admin &&
            !r.outcome &&
            r.owner_id !== data.user &&
            (choice?.request === r.id ? (
              <div>
                <p>
                  Record “{choice.outcome}” for media #{r.media_id}?
                </p>
                <button
                  type="button"
                  className="underline mr-4"
                  onClick={() => void load(0, choice)}
                >
                  Confirm finding
                </button>
                <button type="button" onClick={() => choose(undefined)}>
                  Cancel
                </button>
              </div>
            ) : (
              ['corroborated', 'insufficient'].map((outcome) => (
                <button
                  type="button"
                  className="underline mr-4"
                  key={outcome}
                  onClick={() => choose({ request: r.id, outcome })}
                >
                  {outcome}
                </button>
              ))
            ))}
        </article>
      ))}
      {offset > 0 && (
        <button type="button" onClick={() => void load(offset - 50)}>
          Previous
        </button>
      )}
      {data?.more && (
        <button type="button" onClick={() => void load(offset + 50)}>
          Next
        </button>
      )}
    </fieldset>
  )
}
