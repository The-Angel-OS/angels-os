'use client'
import { useEffect, useRef, useState } from 'react'
import { advance, type Fix } from './road'
import { miles } from './journeyMath'

const control = {
  padding: '10px 12px',
  borderRadius: 8,
  border: '1px solid #527582',
  background: '#193b48',
  color: '#d5f8f0',
  minHeight: 44,
  font: 'inherit',
  cursor: 'pointer',
}
export function Tracker({
  save,
  ready,
}: {
  save: (distance: number, id: string) => void
  ready: boolean
}) {
  const watch = useRef<number | null>(null)
  const [state, set] = useState<'idle' | 'active' | 'done'>('idle')
  const [reading, update] = useState(0)
  const [note, tell] = useState('')
  const id = useRef('')
  function stop() {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current)
    watch.current = null
    id.current = ''
  }
  useEffect(() => stop, [])
  function start() {
    if (!navigator.geolocation || !window.isSecureContext) {
      tell('Location is unavailable. Use the odometer.')
      return
    }
    stop()
    const key = crypto.randomUUID().replaceAll('-', '')
    id.current = key
    update(0)
    set('active')
    tell('Waiting for an accurate location…')
    let last: Fix | null = null,
      total = 0
    try {
      watch.current = navigator.geolocation.watchPosition(
        (p) => {
          if (id.current !== key || document.hidden) return
          const { latitude, longitude, accuracy } = p.coords
          const step = advance(last, { latitude, longitude, accuracy, time: p.timestamp })
          if (!step) {
            tell('Waiting for movement and an accurate signal.')
            return
          }
          tell(
            last && step.last.time - last.time > 60000
              ? 'Signal gap skipped. Check your odometer.'
              : 'Tracking in the foreground',
          )
          last = step.last
          total += step.meters
          update(Math.round(total / 160.9344))
        },
        () => {
          if (id.current !== key) return
          stop()
          set('idle')
          tell('Location lost or declined. Use the odometer or retry.')
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 45000 },
      )
    } catch {
      stop()
      set('idle')
      tell('Location unavailable. Use the odometer.')
    }
  }
  return (
    <section style={{ padding: '12px 0' }}>
      <strong>Foreground GPS · estimate only</strong>
      <p>
        Start while parked. Keep this screen open. Leaving discards unsaved tracking. Coordinates
        stay in memory on this device. Save either this distance or an odometer entry for the drive.
      </p>
      <div role="status">{note}</div>
      {state !== 'idle' && <strong>≈ {miles(reading)} mi </strong>}
      {state === 'idle' ? (
        <button style={control} type="button" onClick={start}>
          Start GPS estimate
        </button>
      ) : state === 'active' ? (
        <button
          style={control}
          type="button"
          onClick={() => {
            const key = id.current
            stop()
            id.current = key + '-done'
            set('done')
            tell('Tracking stopped. Check the label, vehicle and distance.')
          }}
        >
          Stop tracking
        </button>
      ) : (
        <>
          <button
            style={control}
            type="button"
            disabled={!ready || reading < 1 || reading > 30000}
            onClick={() => save(reading, id.current.slice(0, 32))}
          >
            Save GPS estimate
          </button>
          <button
            style={control}
            type="button"
            onClick={() => {
              stop()
              set('idle')
              tell('')
              update(0)
            }}
          >
            Discard
          </button>
          {reading < 1 && <small> At least 0.1 mi required.</small>}
        </>
      )}
    </section>
  )
}
