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
  const [high,setHigh]=useState<number|null>(null)
  const [busy,setBusy]=useState(false)
  const pref='/api/payload-preferences/clearwater-walk-v1'
  async function progress(local:number,upload:boolean){
    setBusy(true)
    try{
      const r=await fetch(pref,{cache:'no-store',credentials:'same-origin'})
      if(!r.ok)throw Error()
      const previous=(await r.json()).value?.completed??0
      if(!Number.isInteger(previous)||previous<0||previous>3)throw Error()
      const completed=Math.max(previous,local)
      if(upload&&completed>previous){
        const response=await fetch(pref,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({value:{completed}})})
        if(!response.ok||(await response.json()).doc?.value?.completed!==completed)throw Error()
      }
      setHigh(upload?completed:previous)
      say(upload?'Progress saved to your account. Notes stayed here.':'')
    }catch{say('Account progress unavailable. Local notes are unchanged.')}
    finally{setBusy(false)}
  }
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
        browser profile could see them. Only the completed step count is shared with your account if you choose Save progress. No payments.
      </p>
      {!rows ? (
        <button className="underline" onClick={resume}>
          Start or resume
        </button>
      ) : (
        <>
          <div className="my-3 space-y-2">
            <p>Account progress · {high===null?'—':high+' / 3'} {high===3?'★ Clearwater storyteller':''}</p>
            <button className="mr-4 underline" disabled={busy} onClick={()=>progress(rows.length,false)}>Check saved progress</button>
            <button className="underline" disabled={busy||!rows.length} onClick={()=>progress(rows.length,true)}>Save progress</button>
            {high!==null && high>rows.length && <button className="ml-4 underline" onClick={()=>{
              const next=[...rows,...Array(high-rows.length).fill('Completed on another device.')]
              try{localStorage.setItem(key,JSON.stringify(next));save(next)}catch{say('Storage unavailable.')}
            }}>Resume at saved step</button>}
          </div>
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
