'use client'
import { useState } from 'react'
const missions = [
  [
    'street',
    'Street storyteller',
    'Pick a public street sign on a familiar walk. Write one detail that would identify it without a map.',
  ],
  [
    'sound',
    'Ten quiet seconds',
    'Listen for ten seconds. Describe the first two sounds you would keep in a film of this place.',
  ],
  [
    'frame',
    'Director’s cut',
    'Choose an existing clip. Write the opening line of a thirty-second story about it.',
  ],
] as const
export function FieldQuest({ owner }: { owner: string }) {
  const key = 'clearwater.fieldwalk.v1.' + owner
  const [rows, save] = useState<string[]>()
  const [draft, write] = useState('')
  const [error, say] = useState('')
  function resume() {
    try {
      const list: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      if (!Array.isArray(list) || list.length > 3 || list.some((x) => typeof x !== 'string'))
        throw Error()
      save(list)
    } catch {
      say('Unable to read this device’s field notes.')
    }
  }
  const stage = missions[rows?.length ?? 0]
  return (
    <section aria-label="Clearwater field walk">
      <h2>Clearwater field walk · Solo pilot</h2>
      <p>
        Three creative challenges. Notes stay in this browser on this device. Anyone using this
        browser profile could see them. No tracking, uploads or payments.
      </p>
      {!rows ? (
        <button className="underline" onClick={resume}>
          Start or resume
        </button>
      ) : (
        <>
          <progress max={3} value={rows.length} /> {rows.length} / 3
          {rows.map((note, i) => (
            <details key={i}>
              <summary>✓ {missions[i][1]}</summary>
              <p>{note}</p>
            </details>
          ))}
          {stage ? (
            <div>
              <h3>{stage[1]}</h3>
              <p>{stage[2]}</p>
              <textarea
                className="w-full bg-background border rounded p-3"
                aria-label="Field note"
                value={draft}
                maxLength={500}
                onChange={(e) => write(e.target.value)}
              />
              <button
                className="underline"
                disabled={draft.trim().length < 5}
                onClick={() => {
                  try {
                    const next = [...rows, draft.trim()]
                    localStorage.setItem(key, JSON.stringify(next))
                    save(next)
                    write('')
                    say('Saved here.')
                  } catch {
                    say('Storage unavailable. Keep your note before leaving.')
                  }
                }}
              >
                Save note and finish challenge
              </button>
            </div>
          ) : (
            <strong>★ Clearwater storyteller · Local badge earned</strong>
          )}
        </>
      )}
      <p role="status">{error}</p>
    </section>
  )
}
