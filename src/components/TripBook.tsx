'use client'
import { useState, useEffect, useRef } from 'react'
import { decodeBook, miles, entry, type Book } from './journeyMath'
import { quests, questNames, morningCard, type Morning } from './journalCommands'
import { questIntent, questProposal } from './journalCommands'
import { storyLead } from './journalCommands'
import { localDay } from './photoDay'
import { JourneyTools } from './JourneyTools'
import { Tracker } from './Tracker'
import { vehicles, vehicleOf, outline, distance, type Vehicle } from './road'
import { saveMileage } from './saveMileage'
type Props = {
  storyPhotos?: string[]
  applyLead?: (title: string, intro: string) => void
  onBrief?: (data: Morning) => void
  command?: string
  useOutline?: (plan: ReturnType<typeof outline>) => void
  expectedOwner?: number
  expectedSite?: number
  day?: string
  origin?: string
  token?: () => string | null | undefined
  archive?: { id: string; title: string; verifiedAt: number }
  useVideo?: (url: string) => void
  useStop?: (label: string) => void
}
const field = {
  background: '#102d39',
  color: '#e2f7f5',
  border: '1px solid #53737e',
  borderRadius: 8,
  font: 'inherit',
  padding: '8px 10px',
  minHeight: 42,
  maxWidth: '100%',
  boxSizing: 'border-box' as const,
}
const row = {
  display: 'flex',
  gap: 8,
  alignItems: 'center',
  flexWrap: 'wrap' as const,
  margin: '8px 0',
}
export function TripBook(props: Props) {
  const [date, setDate] = useState(() => localDay('today'))
  const day = props.day ?? date
  return (
    <div
      style={{
        padding: '10px 12px',
        borderRadius: 12,
        background: '#0d202a',
        color: '#d8eeef',
        fontSize: 14,
      }}
    >
      {!props.day && (
        <label>
          Journey date{' '}
          <input style={field} value={day} type="date" onChange={(e) => setDate(e.target.value)} />
        </label>
      )}
      <Ledger key={JSON.stringify([day, props.origin, props.archive?.id])} {...props} day={day} />
    </div>
  )
}
function Ledger({
  storyPhotos,
  applyLead,
  onBrief,
  command,
  expectedOwner,
  expectedSite,
  origin = '',
  token,
  day,
  archive,
  useVideo,
  useStop,
  useOutline,
}: Props & { day: string }) {
  const [book, show] = useState<Book | null>(null)
  const [previews, preview] = useState<{ id: number; image: string }[]>([])
  const [vehicle, pick] = useState<Vehicle>('none')
  const [label, name] = useState('')
  const [start, begin] = useState('')
  const [end, finish] = useState('')
  const [busy, wait] = useState(false)
  const [notice, say] = useState('')
  const [confirm, ask] = useState('')
  const pending = useRef<AbortController | null>(null)
  const session = useRef<string | null | undefined>(null)
  const [brief, setBrief] = useState<Morning | null>(null)
  function clear() {
    setBrief(null)
    pending.current?.abort()
    pending.current = null
    session.current = null
    preview([])
    show(null)
    pick('none')
    begin('')
    finish('')
    name('')
    wait(false)
    ask('')
    say('')
  }
  useEffect(() => {
    const events = ['storage', 'pagehide', 'nimue:portal']
    events.forEach((e) => window.addEventListener(e, clear))
    document.addEventListener('visibilitychange', clear)
    return () => {
      pending.current?.abort()
      events.forEach((e) => window.removeEventListener(e, clear))
      document.removeEventListener('visibilitychange', clear)
    }
  }, [])
  async function send(action: string, values: Record<string, unknown> = {}) {
    if (pending.current || !day) return
    const jwt = token?.()
    if (
      (token && (!jwt || !/^https:\/\/([a-z0-9-]+\.)?spacesangels\.com$/.test(origin))) ||
      (!token && origin) ||
      (book && session.current !== jwt)
    ) {
      clear()
      say('Sign in on your sync portal.')
      return
    }
    const abort = new AbortController()
    pending.current = abort
    session.current = jwt
    wait(true)
    say('')
    ask('')
    try {
      const res = await fetch(origin + '/api/nimue/logbook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(jwt ? { Authorization: 'JWT ' + jwt } : {}),
        },
        cache: 'no-store',
        redirect: 'error',
        credentials: token ? 'omit' : 'same-origin',
        signal: abort.signal,
        body: JSON.stringify({ ...values, owner: book?.owner, site: book?.site, action, day }),
      })
      if (!res.ok) {
        if (res.status === 409) {
          say(
            action === 'profile'
              ? 'That vehicle name is in use.'
              : action === 'note' || action === 'undo'
                ? 'The list changed. Refresh the review.'
                : 'Already recorded on this day. Reopen to refresh.',
          )
          return
        }
        throw Error()
      }
      const data = await res.json()
      if (action === 'quests' || action === 'quest') {
        if (abort.signal.aborted || document.hidden) return
        const card = morningCard(data, day)
        if (
          !book ||
          token?.() !== jwt ||
          data.owner !== book.owner ||
          data.site !== book.site ||
          !card ||
          !Array.isArray(card.history) ||
          !Array.isArray(card.decisions)
        )
          throw Error()
        setBrief(card)
        onBrief?.(card)
        return
      }
      if (action === 'export') {
        if (abort.signal.aborted || document.hidden) return
        if (
          !book ||
          token?.() !== jwt ||
          data.owner !== book.owner ||
          data.site !== book.site ||
          data.day !== day ||
          typeof data.csv !== 'string' ||
          !data.csv.startsWith('Date,Vehicle,')
        )
          throw Error()
        try {
          await saveMileage(day.slice(0, 7), data.csv)
          if (!abort.signal.aborted) say('CSV export requested. Check your chosen destination.')
        } catch {
          if (!abort.signal.aborted)
            say('Export canceled or unavailable. Try My Nimue in your browser.')
        }
        return
      }
      if (action === 'inspect') {
        if (abort.signal.aborted || document.hidden) return
        if (
          !book ||
          token?.() !== jwt ||
          data.owner !== book.owner ||
          data.site !== book.site ||
          data.day !== day ||
          !Array.isArray(data.previews) ||
          data.previews.length > 4
        )
          throw Error()
        preview(data.previews)
        say(data.previews.length + ' previews loaded. Missing images stay hidden.')
        return
      }
      preview([])
      const result = decodeBook(data, day)
      if (abort.signal.aborted || document.hidden) return
      if (
        token?.() !== jwt ||
        (expectedOwner && expectedOwner !== result.owner) ||
        (expectedSite && expectedSite !== result.site)
      )
        throw Error()
      if (book && (result.owner !== book.owner || result.site !== book.site)) throw Error()
      setBrief(null)
      show(result)
      if (['profile', 'review', 'note', 'undo'].includes(action)) {
        if (action === 'profile') {
          pick(values.slot as Vehicle)
          say('Vehicle saved.')
        }
        if (action === 'note' || action === 'undo')
          say('Reminder updated. No media ownership changed.')
        return
      }
      begin('')
      finish('')
      name('')
      if (action !== 'view')
        say(
          action === 'remove'
            ? 'Removed from this journal.'
            : action === 'trip' || action === 'gps'
              ? 'Journey saved.'
              : 'Linked to this day.',
        )
    } catch {
      if (!abort.signal.aborted) {
        clear()
        say('Check your sync portal and My Nimue access. Reopen before retrying.')
      }
    } finally {
      if (!abort.signal.aborted) {
        pending.current = null
        wait(false)
      }
    }
  }
  const request = questIntent(command || '')
  const lead = brief && storyPhotos ? storyLead(brief, storyPhotos) : null
  const proposal = brief ? questProposal(command || '', brief) : null
  const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
  useEffect(() => {
    if (book && request && !pending.current) void send('quests', { zone: zone() })
  }, [book, command])
  const names = { ...vehicles, ...book?.profiles }
  const trip = { action: 'trip', label, start, end, vehicle }
  const plan = outline(book?.rows || [])
  const valid = entry(trip)
  const linked = archive && book?.rows.some((r) => r.video === archive.id)
  return (
    <div>
      <div style={row}>
        <button
          type="button"
          style={field}
          disabled={busy || !day}
          onClick={() => (book ? clear() : send('view'))}
        >
          {book
            ? 'Close log'
            : archive
              ? 'Link to my journal'
              : request
                ? 'Review daily timeline and quests · ' + day
                : command
                  ? 'Review mileage request'
                  : 'Journeys & verified videos'}
        </button>
        {origin && <small>{origin.replace('https://', '')}</small>}
      </div>
      <div role="status">{busy ? 'Checking…' : notice}</div>
      {book && (
        <fieldset disabled={busy} style={{ padding: 0, border: 0, minWidth: 0, margin: 0 }}>
          {!archive && (
            <section style={{ marginBottom: 12 }}>
              <button
                type="button"
                style={field}
                onClick={() =>
                  brief
                    ? setBrief(null)
                    : send('quests', { zone: Intl.DateTimeFormat().resolvedOptions().timeZone })
                }
              >
                {brief ? 'Hide quests' : 'Leo quests & history · Daily timeline'}
              </button>
              {brief && (
                <>
                  <h4>Daily timeline · {day}</h4>
                  {brief.hours?.length ? (
                    <>
                      <ol style={{ paddingLeft: 16 }}>
                        {brief.hours.map((h) => (
                          <li key={h.hour} style={{ marginBottom: 6 }}>
                            <strong>
                              {h.hour === 24
                                ? 'Other log dates'
                                : String(h.hour).padStart(2, '0') + ':00'}
                            </strong>{' '}
                            ·{' '}
                            {[
                              [h.photos, 'photos'],
                              [h.receipts, 'receipts'],
                              [h.drives, 'drives'],
                              [h.videos, 'videos'],
                            ]
                              .filter(([count]) => count)
                              .map(([count, name]) => count + ' ' + name)
                              .join(' · ')}
                          </li>
                        ))}
                      </ol>
                      <small>
                        Local sync and journal entry hours. A drive or video entered on a different
                        date is grouped separately.
                      </small>
                    </>
                  ) : (
                    <p>No synced photos, receipts, drives or linked videos for this day.</p>
                  )}
                  {lead && (
                    <section style={{ padding: 12, background: '#14333d', borderRadius: 10 }}>
                      <strong>Leo’s story notes · private</strong>
                      {lead.prompts.map((p) => (
                        <p key={p}>{p}</p>
                      ))}
                      {lead.title ? (
                        <>
                          <p>Suggested opening from selected photos</p>
                          <strong>{lead.title}</strong>
                          <p>{lead.intro}</p>
                          {applyLead ? (
                            <button
                              style={field}
                              type="button"
                              onClick={() => applyLead(lead.title, lead.intro)}
                            >
                              Use opening in editor
                            </button>
                          ) : (
                            <p>Keeping your existing title and introduction.</p>
                          )}
                        </>
                      ) : (
                        <p>Select photos in the editor for an opening.</p>
                      )}
                    </section>
                  )}
                  {request?.kind &&
                    (proposal ? (
                      <button
                        type="button"
                        style={field}
                        onClick={() =>
                          send('quest', {
                            kind: proposal.kind,
                            state: proposal.state,
                            zone: zone(),
                          })
                        }
                      >
                        Confirm {proposal.label}
                      </button>
                    ) : (
                      <p role="status">
                        No matching pending change. Check the day and history below.
                      </p>
                    ))}
                  <p>Private checklist · {day}. Only you mark a task complete.</p>
                  {quests(brief).map((t) => (
                    <div key={t.kind}>
                      <strong>{t.label}</strong>
                      {(['done', 'dismissed'] as const).map((state) => (
                        <button
                          key={state}
                          type="button"
                          style={field}
                          onClick={() =>
                            send('quest', {
                              kind: t.kind,
                              state,
                              zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                            })
                          }
                        >
                          {state === 'done' ? 'Done' : 'Dismiss'}
                        </button>
                      ))}
                    </div>
                  ))}
                  {!quests(brief).length && <p>All caught up for this day.</p>}
                  <h4>Quest history</h4>
                  {!brief.history?.length && <p>No decisions yet.</p>}
                  {brief.history?.map((d) => (
                    <div key={d.day + d.kind}>
                      {d.day} · {questNames[d.kind]} · {d.state}{' '}
                      {d.day === day && (
                        <button
                          type="button"
                          style={field}
                          onClick={() =>
                            send('quest', {
                              kind: d.kind,
                              state: 'undo',
                              zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                            })
                          }
                        >
                          Undo
                        </button>
                      )}
                    </div>
                  ))}
                  <small>Selected day and latest 20 decisions. Open a date to undo.</small>
                </>
              )}
            </section>
          )}
          {archive ? (
            <>
              {linked ? (
                <small>Linked on {day}</small>
              ) : (
                <button
                  type="button"
                  style={field}
                  disabled={!archive.verifiedAt}
                  onClick={() =>
                    send('link', {
                      video: archive.id,
                      label: archive.title.slice(0, 120),
                      reviewed: true,
                    })
                  }
                >
                  Save playback-checked link for {day}
                </button>
              )}
              <p>
                Only the chosen day, YouTube ID and title are shared with this journal. Removing a
                journal link leaves the video and local cleanup history alone.
              </p>
            </>
          ) : (
            <>
              <div style={{ ...row, justifyContent: 'space-between' }}>
                <strong style={{ fontSize: 19, color: '#99ead5' }}>
                  {miles(book.today)} mi this day
                </strong>
                <span>{miles(book.month)} mi this month</span>
              </div>
              <div style={row}>
                <label>
                  Vehicle{' '}
                  <select
                    style={field}
                    value={vehicle}
                    onChange={(e) => pick(e.target.value as Vehicle)}
                  >
                    {Object.entries(names)
                      .filter(([key]) => !/^v[1-4]$/.test(key) || book.profiles?.[key as Vehicle])
                      .map(([key, title]) => (
                        <option key={key} value={key}>
                          {title}
                        </option>
                      ))}
                  </select>
                </label>
                <button type="button" style={field} onClick={() => send('export')}>
                  Export {day.slice(0, 7)} CSV · all vehicles
                </button>
              </div>
              <small>Includes private labels and readings. Choose a trusted destination.</small>
              <JourneyTools
                book={book}
                send={send}
                command={request ? undefined : command}
                previews={previews}
              />
              {book.rows.length < 100 && (
                <p>
                  {names[vehicle]} ·{' '}
                  {miles(
                    book.rows
                      .filter((r) => !r.video && vehicleOf(r.key) === vehicle)
                      .reduce((sum, r) => sum + distance(r), 0),
                  )}{' '}
                  mi this day
                </p>
              )}
              <label>
                Journey label
                <input
                  style={{ ...field, width: '100%' }}
                  maxLength={120}
                  value={label}
                  placeholder="Morning drive"
                  onChange={(e) => name(e.target.value)}
                />
              </label>
              <div style={row}>
                {[
                  ['Start', start, begin],
                  ['End', end, finish],
                ].map(([text, value, update]) => (
                  <label key={String(text)} style={{ flex: 1, minWidth: 105 }}>
                    {String(text)} miles
                    <input
                      style={{ ...field, width: '100%' }}
                      inputMode="decimal"
                      value={String(value)}
                      onChange={(e) => (update as (v: string) => void)(e.target.value)}
                    />
                  </label>
                ))}
              </div>
              <button
                style={field}
                type="button"
                disabled={!valid}
                onClick={() => send('trip', trip)}
              >
                Record journey
                {valid ? ' · ' + miles(Number(valid.end) - Number(valid.start)) + ' mi' : ''}
              </button>
              <p>
                Use the odometer to one decimal place. Only labels or videos you choose go into the
                editor.
              </p>
              {day === localDay('today') && (
                <Tracker
                  key={JSON.stringify(book.rows.map((r) => r.key))}
                  ready={!!label.trim()}
                  save={(tenths, id) => send('gps', { label, vehicle, tenths, id })}
                />
              )}
              {useOutline && (plan.stops.length > 0 || plan.video) && (
                <button
                  type="button"
                  style={field}
                  onClick={() => {
                    useOutline(plan)
                    say('Review the order and select photos before saving.')
                  }}
                >
                  Preview {plan.stops.length} stops{plan.video ? ' + one video' : ''} in story
                </button>
              )}
              {book.rows.map((r) => (
                <div
                  key={r.key}
                  style={{
                    borderTop: '1px solid #365462',
                    padding: '8px 0',
                    overflowWrap: 'anywhere',
                  }}
                >
                  <strong>
                    {!r.video && names[vehicleOf(r.key)] + ' · '}
                    {r.label}
                  </strong>
                  <div>
                    {r.video
                      ? 'Playback marked verified'
                      : r.key.startsWith('g-')
                        ? 'GPS estimate · ' + miles(distance(r)) + ' mi'
                        : miles(Number(r.start)) +
                          ' → ' +
                          miles(Number(r.end)) +
                          ' · ' +
                          miles(Number(r.end) - Number(r.start)) +
                          ' mi'}
                  </div>
                  <div style={row}>
                    {r.video && (
                      <a
                        style={field}
                        href={'https://youtu.be/' + r.video}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Watch ↗
                      </a>
                    )}
                    {r.video && useVideo && (
                      <button
                        type="button"
                        style={field}
                        onClick={() => {
                          useVideo('https://youtu.be/' + r.video)
                          say('Video selected. Select photos to review the draft.')
                        }}
                      >
                        Use video
                      </button>
                    )}
                    {!r.video && useStop && r.label.length <= 80 && (
                      <button
                        type="button"
                        style={field}
                        onClick={() => {
                          useStop(r.label)
                          say('Label added to stops.')
                        }}
                      >
                        Add stop
                      </button>
                    )}
                    <button
                      type="button"
                      style={field}
                      onClick={() =>
                        confirm === r.key ? send('remove', { key: r.key }) : ask(r.key)
                      }
                    >
                      {confirm === r.key ? 'Confirm removal' : 'Remove'}
                    </button>
                    {confirm === r.key && (
                      <button type="button" style={field} onClick={() => ask('')}>
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {book.rows.length === 100 && <small>Showing the latest 100 records.</small>}
            </>
          )}
        </fieldset>
      )}
    </div>
  )
}
