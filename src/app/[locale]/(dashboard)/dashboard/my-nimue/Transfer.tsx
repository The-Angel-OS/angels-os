'use client'
import { useState } from 'react'

export function Transfer({ site, files }: { site: number; files: number[] }) {
  const [targets, setTargets] = useState<{ id: number; name: string }[]>([])
  const [target, choose] = useState(0)
  const [file, pick] = useState(0)
  const [state, set] = useState('')
  const [busy, wait] = useState(false)
  async function run(action: string) {
    wait(true)
    try {
      if (action === 'list') {
        const res = await fetch('/api/nimue/portals', { cache: 'no-store' })
        if (!res.ok) throw Error()
        const { sites } = await res.json()
        const eligible = sites.filter((t: { sync: boolean; id: number }) => t.sync && t.id !== site)
        setTargets(eligible)
        set(eligible.length ? 'choose' : 'empty')
      } else {
        const res = await fetch('/api/nimue/suitcase', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, site, target, file }),
        })
        if (!res.ok) throw Error()
        set((await res.json()).state)
      }
    } catch {
      set('error')
    } finally {
      wait(false)
    }
  }
  if (!files.length)
    return (
      <p>
        No signed images eligible for transfer here. Older files remain in their original portal.
      </p>
    )
  return (
    <section className="space-y-3 rounded-xl border p-5 [&_button]:rounded-lg [&_button]:bg-primary [&_button]:p-2 [&_button]:text-primary-foreground [&_select]:rounded [&_select]:border [&_select]:bg-background [&_select]:p-2">
      <h2 className="text-xl font-semibold">Copy a signed upload</h2>
      <p>
        Only portals you control can send and receive files. Choose one JPEG, PNG or WebP up to 12
        MiB. Copying keeps the original and your current sync destination.
      </p>
      <fieldset disabled={busy} className="flex flex-wrap gap-3">
        {!targets.length ? (
          <button onClick={() => run('list')}>Find eligible portals</button>
        ) : (
          <>
            <select
              aria-label="Original"
              value={file}
              onChange={(e) => {
                pick(+e.target.value)
                set('choose')
              }}
            >
              <option value={0}>Select original</option>
              {files.map((id) => (
                <option key={id} value={id}>
                  Media #{id}
                </option>
              ))}
            </select>
            <select
              aria-label="Destination"
              value={target}
              onChange={(e) => {
                choose(+e.target.value)
                set('choose')
              }}
            >
              <option value={0}>Destination portal</option>
              {targets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            {target > 0 && file > 0 && (
              <button onClick={() => run('preview')}>Check transfer</button>
            )}
            {state === 'ready' && (
              <>
                <p>
                  The destination library and anyone with its direct URL may access the copy. File
                  metadata may include location information.
                </p>
                <button onClick={() => run('copy')}>Copy and verify</button>
              </>
            )}
            {state === 'copied' && (
              <button onClick={() => run('undo')}>Archive copied feed entry</button>
            )}
          </>
        )}
      </fieldset>
      <p role="status">
        {busy
          ? 'Working…'
          : state === 'copied'
            ? 'Copy verified. Archiving removes the entry from the active feed and retains the library file.'
            : state === 'archived'
              ? 'Feed entry archived. Both files are retained.'
              : state === 'empty'
                ? 'No other eligible portals.'
                : state === 'error'
                  ? 'Unable to confirm this action. Check your access and the file, then preview again.'
                  : ''}
      </p>
    </section>
  )
}
