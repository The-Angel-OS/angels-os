'use client'
import { useEffect, useState } from 'react'
import { journeyKey, readTest, type LocalStop, type Journey } from '@/services/journeys'
export function Replay({ trails }: { trails: Journey[] }) {
  const [index, select] = useState(0),
    [step, show] = useState(0),
    [playing, play] = useState(false)
  const [test, setTest] = useState<LocalStop[] | null>(null)
  const [error, setError] = useState(false)
  useEffect(() => {
    try {
      setTest(readTest(sessionStorage.getItem(journeyKey)))
    } catch {
      setError(true)
    }
  }, [])
  const steps = trails[index]?.steps || []
  useEffect(() => {
    if (!playing) return
    if (step >= steps.length - 1) {
      play(false)
      return
    }
    const timer = setTimeout(() => show(step + 1), 1600)
    return () => clearTimeout(timer)
  }, [playing, step, steps.length])
  return (
    <div className="space-y-3 [&_button]:rounded-md [&_button]:border [&_button]:px-3 [&_button]:py-2">
      <h3 className="font-semibold">Recent public journeys</h3>
      <p className="text-sm text-muted-foreground">
        Up to 25 multi-page trails from the latest 3,000 requests in seven days. Daily visitor codes
        can combine tabs or people. A 30-minute gap, midnight UTC or a private route breaks the
        trail. Gaps measure time until the next request, not reading time.
      </p>
      {steps.length ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Journey"
              className="max-w-full rounded border bg-background p-2"
              value={index}
              onChange={(e) => {
                select(+e.target.value)
                show(0)
                play(false)
              }}
            >
              {trails.map((t, i) => (
                <option key={i} value={i}>
                  Journey {i + 1} · {t.steps.length} steps{t.truncated ? ' (latest only)' : ''}
                </option>
              ))}
            </select>
            <button
              onClick={() => {
                if (step >= steps.length - 1) show(0)
                play(!playing)
              }}
            >
              {playing ? 'Pause' : 'Play steps'}
            </button>
            <span className="text-xs">1.6 seconds per step</span>
          </div>
          <ol className="space-y-1">
            {steps.map((s, i) => (
              <li key={i}>
                <button
                  className={
                    'flex w-full flex-wrap justify-between gap-1 text-left ' +
                    (step === i ? 'border-primary bg-primary/10' : '')
                  }
                  aria-current={step === i ? 'step' : undefined}
                  onClick={() => {
                    play(false)
                    show(i)
                  }}
                >
                  <span className="break-all">
                    {i + 1}. {s.path}
                  </span>
                  <small>
                    {s.gap === null ? 'Last request · duration unknown' : s.gap + 's until next'}
                  </small>
                </button>
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p>No eligible multi-page trails yet.</p>
      )}
      <h3 className="font-semibold">Measure your own walkthrough</h3>
      <p className="text-sm">
        Start here, browse public pages in this tab, then return to Site Log. Up to 60 steps and
        visible-tab times stay in this tab only. No screenshots, clicks or form contents.
      </p>
      {test?.map((s, i) => (
        <p key={i} className="break-all text-sm">
          {i + 1}. {s.path} · {(s.ms / 1000).toFixed(1)}s visible
        </p>
      ))}
      {error ? (
        <p>Tab storage unavailable.</p>
      ) : test ? (
        <button
          onClick={() => {
            sessionStorage.removeItem(journeyKey)
            setTest(null)
          }}
        >
          Stop and clear walkthrough
        </button>
      ) : (
        <button
          onClick={() => {
            try {
              sessionStorage.setItem(journeyKey, '[]')
              location.assign('/')
            } catch {
              setError(true)
            }
          }}
        >
          Start local walkthrough
        </button>
      )}
    </div>
  )
}
