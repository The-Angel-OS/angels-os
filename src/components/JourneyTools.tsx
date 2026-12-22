'use client'
import { propose } from './journalCommands'
import { useState } from 'react'
import { miles, vehicles, profileName, type Vehicle, type Review } from './road'
import type { Book } from './journeyMath'
type Send = (action: string, values?: Record<string, unknown>) => void
const button = {
  background: '#193b48',
  border: '1px solid #527582',
  borderRadius: 9,
  color: '#d5f8f0',
  padding: '9px 12px',
  minHeight: 44,
  font: 'inherit',
  cursor: 'pointer',
}
const line = {
  display: 'flex',
  gap: 8,
  alignItems: 'center',
  flexWrap: 'wrap' as const,
  margin: '10px 0',
}
const heading = {
  cursor: 'pointer',
  padding: '12px 0',
  fontWeight: 600,
  color: '#9be3d2',
  borderTop: '1px solid #31515c',
}
export function JourneyTools({
  book,
  send,
  command = '',
  previews = [],
}: {
  book: Book
  send: Send
  command?: string
  previews?: { id: number; image: string }[]
}) {
  const [request, ask] = useState(command)
  const proposal = request ? propose(request, book) : null
  const names = { ...vehicles, ...book.profiles }
  const [slot, setSlot] = useState<Vehicle>('van')
  const [title, setTitle] = useState('')
  const duplicate = Object.entries(names).some(
    ([k, n]) => k !== slot && n.toLowerCase() === title.trim().toLowerCase(),
  )
  return (
    <>
      <details open={command ? true : undefined}>
        <summary style={heading}>Ask Leo · vehicles and mileage</summary>
        <p>
          Try “Show mileage for Escape”, “Add vehicle Bluebird”, “Rename vehicle Bluebird to Robin”
          or “Log drive Escape from 120 to 132 for Pier”.
        </p>
        <input
          aria-label="Mileage request"
          style={{ ...button, width: '100%', boxSizing: 'border-box' }}
          maxLength={230}
          value={request}
          onChange={(e) => ask(e.target.value)}
          placeholder="Show mileage for Escape"
        />
        {request && (
          <div style={line} role="status">
            {proposal?.label || 'Check the vehicle name, readings and request format.'}
            {proposal?.action && (
              <button
                type="button"
                style={button}
                onClick={() => {
                  if (proposal.action) {
                    send(proposal.action, proposal.values)
                    ask('')
                  }
                }}
              >
                Confirm {proposal.action === 'trip' ? 'drive' : 'vehicle change'}
              </button>
            )}
          </div>
        )}
      </details>
      <details>
        <summary style={heading}>Mileage report · {book.day.slice(0, 7)}</summary>
        {book.report?.length ? (
          book.report.map((r) => (
            <div style={line} key={r.slot}>
              <strong>
                {names[r.slot]} · {miles(r.manual + r.gps)} mi
              </strong>
              <span>
                {r.trips} {r.trips === 1 ? 'drive' : 'drives'}
              </span>
              <span>
                {miles(r.manual)} odometer · {miles(r.gps)} GPS
              </span>
            </div>
          ))
        ) : (
          <p>No drives recorded this month.</p>
        )}
      </details>
      <details>
        <summary style={heading}>Manage vehicles</summary>
        <p>
          Choose a vehicle to rename or an empty slot to add one. Renaming also updates past reports
          and exports.
        </p>
        <div style={line}>
          <select
            style={button}
            aria-label="Vehicle profile"
            value={slot}
            onChange={(e) => {
              setSlot(e.target.value as Vehicle)
              setTitle('')
            }}
          >
            {Object.entries(names)
              .slice(1)
              .map(([key, value], i) => (
                <option key={key} value={key}>
                  {key.startsWith('v') && key !== 'van' && !book.profiles?.[key as Vehicle]
                    ? 'Empty slot ' + (i + 1)
                    : value}
                </option>
              ))}
          </select>
          <input
            style={{ ...button, maxWidth: '100%', boxSizing: 'border-box' }}
            aria-label="Vehicle name"
            value={title}
            maxLength={40}
            placeholder="Vehicle name"
            onChange={(e) => setTitle(e.target.value)}
          />
          <button
            style={button}
            type="button"
            disabled={!profileName(title) || duplicate}
            onClick={() => {
              send('profile', { slot, name: title.trim() })
              setTitle('')
            }}
          >
            Save vehicle
          </button>
        </div>
        {duplicate && <p>Choose a different name.</p>}
      </details>
      <details>
        <summary style={heading}>Legacy upload review · all dates</summary>
        <p>
          Review older uploads with no recorded creator. Acknowledging removes a reminder only.
          Ownership, access and transfer eligibility stay unchanged.
        </p>
        <button style={button} type="button" onClick={() => send('review')}>
          {book.review ? 'Refresh review' : 'Check older uploads'}
        </button>
        {book.review && (
          <ReviewList
            key={JSON.stringify(book.review)}
            rows={book.review}
            send={send}
            previews={previews}
          />
        )}
      </details>
    </>
  )
}
function ReviewList({
  rows,
  send,
  previews,
}: {
  rows: Review[]
  send: Send
  previews: { id: number; image: string }[]
}) {
  const [page, turn] = useState(0)
  const visible = rows.slice(page * 4, page * 4 + 4)
  const inspect = visible.filter((r) => r.eligible).map((r) => r.id)
  const [pending, set] = useState('')
  const held = rows.filter((r) => !r.eligible).length
  if (!rows.length) return <p>No legacy uploads found.</p>
  if (rows.length > 5000)
    return <p>More than 5,000 items. Review this inventory with an operator.</p>
  return (
    <>
      <p>
        {rows.filter((r) => r.eligible && !r.noted).length} consistent · {held} held for conflicting
        or incomplete evidence · {rows.filter((r) => r.eligible && r.noted).length} acknowledged
      </p>
      <p>
        Each match has one channel and a matching media link. Held items have missing or conflicting
        evidence. Only readable matches can show a thumbnail.
      </p>
      <div style={line}>
        <button type="button" style={button} disabled={!page} onClick={() => turn(page - 1)}>
          Previous
        </button>
        <span>
          {page + 1} / {Math.ceil(rows.length / 4)}
        </span>
        <button
          type="button"
          style={button}
          disabled={(page + 1) * 4 >= rows.length}
          onClick={() => turn(page + 1)}
        >
          Next
        </button>
        <button
          type="button"
          style={button}
          disabled={!inspect.length}
          onClick={() => send('inspect', { ids: inspect })}
        >
          Load private previews
        </button>
      </div>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(min(135px,100%),1fr))',
          gap: 8,
        }}
      >
        {visible.map((r) => {
          const image = r.eligible && previews.find((p) => p.id === r.id)?.image
          return (
            <div
              key={r.id}
              style={{
                background: '#142f3b',
                padding: 10,
                borderRadius: 10,
                overflowWrap: 'anywhere',
              }}
            >
              {image && image.startsWith('data:image/jpeg;base64,') && (
                <img
                  alt={'Upload ' + r.id}
                  src={image}
                  style={{ width: '100%', height: 116, objectFit: 'contain' }}
                />
              )}
              <strong>
                #{r.channel} · {r.id}
              </strong>
              {r.synced && <div>Synced {new Date(r.synced).toLocaleDateString()}</div>}
              <small>
                {r.eligible
                  ? r.noted
                    ? 'Acknowledged'
                    : 'Unsigned · consistent'
                  : 'Held · preview blocked'}
              </small>
            </div>
          )
        })}
      </div>
      <p>
        Confirmations below apply to the entire displayed channel batch, across pages. Check its IDs
        first.
      </p>
      {Array.from(new Set(rows.map((r) => r.channel)))
        .sort()
        .map((channel) => {
          const group = rows.filter((r) => r.channel === channel)
          const blocked = group.filter((r) => !r.eligible).length
          return (
            <div key={channel} style={{ padding: '10px 0', borderTop: '1px solid #31515c' }}>
              <strong>#{channel}</strong> · {blocked} held
              {['note', 'undo'].map((action) => {
                const ids = group
                  .filter((r) => r.eligible && r.noted === (action === 'undo'))
                  .slice(0, 200)
                  .map((r) => r.id)
                const key = channel + action
                if (!ids.length) return null
                return (
                  <div style={line} key={action}>
                    <button
                      type="button"
                      style={button}
                      onClick={() => {
                        if (pending === key) {
                          set('')
                          send(action, { ids })
                        } else set(key)
                      }}
                    >
                      {pending === key ? 'Confirm · ' : ''}
                      {action === 'note' ? 'Acknowledge' : 'Undo'} {ids.length}
                    </button>
                    {pending === key && (
                      <button type="button" style={button} onClick={() => set('')}>
                        Cancel
                      </button>
                    )}
                    <details>
                      <summary style={{ cursor: 'pointer' }}>Media IDs</summary>
                      {ids.join(', ')}
                    </details>
                  </div>
                )
              })}
            </div>
          )
        })}
    </>
  )
}
