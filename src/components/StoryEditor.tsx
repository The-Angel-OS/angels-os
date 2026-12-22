'use client'
import { useState } from 'react'
import { readStory, refine, videoId, type DaySummary, type Story } from './journal'
import type { Moment } from './photoDay'

const row = { display: 'flex', gap: 8, flexWrap: 'wrap' as const, alignItems: 'center' }
const field = {
  background: '#102c38',
  color: '#ebfaff',
  border: '1px solid #527282',
  borderRadius: 8,
  font: 'inherit',
  padding: 9,
  minHeight: 42,
  boxSizing: 'border-box' as const,
}
const wide = { ...field, width: '100%' }
export function DayTimeline({ summary }: { summary: DaySummary }) {
  const peak = Math.max(1, ...summary.periods)
  return (
    <div style={{ margin: '12px 0' }}>
      <div style={row}>
        {['Morning', 'Afternoon', 'Evening'].map((part, i) => (
          <div key={part} style={{ flex: 1 }}>
            <div style={{ height: 4, background: '#254759', borderRadius: 3 }}>
              <div
                style={{
                  height: 4,
                  background: '#75e1c2',
                  width: (100 * summary.periods[i]) / peak + '%',
                }}
              />
            </div>
            <div style={{ fontSize: 12, marginTop: 4 }}>
              {part} · {summary.periods[i]}
            </div>
          </div>
        ))}
      </div>
      {summary.trips !== undefined && (
        <div style={{ padding: '10px 0', lineHeight: 1.65 }}>
          <strong>Private daily briefing</strong>
          <div>
            {summary.periods.reduce((a, b) => a + b, 0)} photos · {summary.receipts} receipt syncs ·{' '}
            {summary.linked} playback-checked videos
          </div>
          <div>
            {summary.trips} drives · {((summary.tenths ?? 0) / 10).toFixed(1)} mi including
            estimates
          </div>
        </div>
      )}
      <small>{summary.activity} private sync events · excluded from drafts</small>
      {summary.videos.length > 0 && (
        <details style={{ marginTop: 8 }}>
          <summary style={{ cursor: 'pointer', color: '#a0efd9' }}>
            Portal videos · {summary.videos.length}
          </summary>
          {summary.videos.map((v) => (
            <a
              key={v.id}
              href={'https://www.youtube.com/watch?v=' + v.id}
              target="_blank"
              rel="noopener noreferrer"
              style={{ display: 'block', padding: '10px 0', color: '#b4deff' }}
            >
              {v.title} ↗
            </a>
          ))}
          <small>Opening YouTube can clear unsaved selections.</small>
        </details>
      )}
    </div>
  )
}
export function StoryEditor({
  story,
  change,
  photos,
  order,
  summary,
  busy,
}: {
  story: Story
  change: (s: Story) => void
  photos: Moment[]
  order: (ids: number[]) => void
  summary: DaySummary | null
  busy: boolean
}) {
  const [command, type] = useState('')
  const [focus, focusOn] = useState<number | null>(null)
  const current = photos.find((p) => p.id === focus) ?? photos[0]
  const index = photos.indexOf(current)
  const [note, say] = useState('')
  function apply(text: string) {
    const next = refine(
      text,
      story,
      photos.map((p) => p.id),
    )
    if (!next) {
      say('Check the photo numbers or use one of the examples below.')
      return
    }
    change(next.story)
    order(next.ids)
    say('Preview updated.')
    type('')
  }
  return (
    <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: '12px 0', minWidth: 0 }}>
      <legend style={{ fontSize: 17, color: '#a0efd9', marginBottom: 8 }}>Shape your story</legend>
      {current && (
        <section style={{ padding: 12, background: '#0b1b23', borderRadius: 16, marginBottom: 12 }}>
          <div style={{ ...row, justifyContent: 'space-between' }}>
            <strong>{story.title || 'Story preview'}</strong>
            <span>
              {index + 1} / {photos.length}
            </span>
          </div>
          <img
            src={current.image}
            alt={'Preview photo ' + (index + 1)}
            style={{
              width: '100%',
              height: 'min(36vh,320px)',
              objectFit: 'contain',
              borderRadius: 12,
              background: '#050d14',
            }}
          />
          <div style={{ ...row, justifyContent: 'space-between', margin: '8px 0' }}>
            <button
              type="button"
              style={field}
              disabled={index <= 0}
              onClick={() => focusOn(photos[index - 1].id)}
            >
              Previous
            </button>
            <button
              type="button"
              style={field}
              disabled={index === 0}
              onClick={() =>
                order([current.id, ...photos.filter((p) => p.id !== current.id).map((p) => p.id)])
              }
            >
              {index === 0 ? 'First photo' : 'Move to front'}
            </button>
            <button
              type="button"
              style={field}
              disabled={index >= photos.length - 1}
              onClick={() => focusOn(photos[index + 1].id)}
            >
              Next
            </button>
          </div>
          {story.intro && (
            <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{story.intro}</p>
          )}
          <small>
            Private preview · Tap a thumbnail to inspect it. The first photo opens the sequence.
          </small>
        </section>
      )}
      <div style={row}>
        <input
          style={{ ...field, flex: 1, minWidth: 100 }}
          aria-label="Edit request"
          placeholder="Move photo 2 to 1"
          maxLength={2100}
          value={command}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.stopPropagation()
              apply(command)
            }
          }}
        />
        <button type="button" style={field} onClick={() => apply(command)}>
          Apply edit
        </button>
      </div>
      <div role="status">{note}</div>
      <details style={{ margin: '7px 0' }}>
        <summary>Local edit examples</summary>
        {[
          'Title it The morning walk',
          'Add stop Edgewater Drive',
          'Move photo 2 to 1',
          'Reverse photos',
          'Swap photos 1 and 2',
          'Remove photo 2',
          'Replace paragraph 1 with We left at dawn.',
          'Remove stop 2',
          'Remove video',
          'Replace intro with We took the long way home.',
          'Add paragraph Max waited at the door.',
        ].map((t) => (
          <button
            type="button"
            style={{ ...field, margin: 2, textAlign: 'left' }}
            key={t}
            onClick={() => type(t)}
          >
            {t}
          </button>
        ))}
      </details>
      <label>
        Title
        <input
          style={wide}
          maxLength={100}
          value={story.title}
          onChange={(e) => change({ ...story, title: e.target.value })}
        />
      </label>
      <label>
        Introduction
        <textarea
          rows={3}
          style={wide}
          maxLength={2000}
          value={story.intro}
          onChange={(e) => change({ ...story, intro: e.target.value })}
        />
      </label>
      <label>
        Journey · one stop per line
        <textarea
          rows={2}
          style={wide}
          value={story.stops.join('\n')}
          onChange={(e) =>
            change({ ...story, stops: e.target.value ? e.target.value.split('\n') : [] })
          }
        />
      </label>
      <small>
        {story.stops.filter(Boolean).join(' → ') || 'Only stops you enter will appear.'}
      </small>
      <div style={{ display: 'flex', overflowX: 'auto', gap: 8, margin: '12px 0' }}>
        {photos.map((m, i) => (
          <div key={m.id} style={{ flex: '0 0 102px' }}>
            <button
              type="button"
              aria-label={'Inspect photo ' + (i + 1)}
              aria-pressed={m.id === current?.id}
              onClick={() => focusOn(m.id)}
              style={{
                padding: 0,
                background: 'transparent',
                border: m.id === current?.id ? '2px solid #75e1c2' : '2px solid transparent',
                borderRadius: 10,
              }}
            >
              <img
                src={m.image}
                alt={'Selection ' + (i + 1)}
                style={{ width: 102, height: 74, objectFit: 'cover', borderRadius: 8 }}
              />
            </button>
            <div>
              {i + 1} · {m.time}
            </div>
            <button
              type="button"
              style={field}
              aria-label={'Move photo ' + (i + 1) + ' earlier'}
              disabled={!i}
              onClick={() => apply('move photo ' + (i + 1) + ' to ' + i)}
            >
              ←
            </button>
            <button
              type="button"
              style={field}
              aria-label={'Move photo ' + (i + 1) + ' later'}
              disabled={i === photos.length - 1}
              onClick={() => apply('move photo ' + (i + 1) + ' to ' + (i + 2))}
            >
              →
            </button>
          </div>
        ))}
      </div>
      {!!summary?.videos.length && (
        <label>
          Public portal videos published this day
          <select
            style={wide}
            value={videoId(story.video)}
            onChange={(e) =>
              change({
                ...story,
                video: e.target.value ? 'https://youtu.be/' + e.target.value : '',
              })
            }
          >
            <option value="">No portal video</option>
            {summary.videos.map((v) => (
              <option value={v.id} key={v.id}>
                {v.title}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        YouTube link · optional
        <input
          type="url"
          style={wide}
          placeholder="Paste a video or a verified stitch"
          value={story.video}
          maxLength={240}
          onChange={(e) => change({ ...story, video: e.target.value })}
        />
      </label>
      {!readStory(story) && (
        <div role="alert">
          Check the YouTube URL and use up to 12 nonempty stops of 80 characters each.
        </div>
      )}
    </fieldset>
  )
}
