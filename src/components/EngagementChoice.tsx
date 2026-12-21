'use client'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { group, type Category } from '@/services/measures'
import { publicRoute } from '@/services/journeys'
const key = 'guardian.measure.v1',
  ref = key + '.sign'
function allowed() {
  try {
    return (
      !(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl &&
      navigator.doNotTrack !== '1' &&
      sessionStorage.getItem(key) === 'yes'
    )
  } catch {
    return false
  }
}
function record(kind: Category, seconds = 0, depth = 0, exit = false) {
  if (!allowed()) return
  try {
    if (kind === 'sign') sessionStorage.setItem(ref, String(Date.now()))
    const since = Date.now() - Number(sessionStorage.getItem(ref))
    const source = since >= 0 && since < 1800000 ? 'sign' : 'direct'
    void fetch('/api/guardian/engagement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true,
      body: JSON.stringify({ consent: true, kind, source, seconds, depth, exit }),
    }).catch(() => {})
  } catch {}
}
export function markCommerce(kind: 'basket' | 'handoff' | 'sign') {
  record(kind)
}
export function EngagementChoice() {
  const path = usePathname()
  const route = publicRoute(path || '')
  const [enabled, set] = useState(false),
    [blocked, block] = useState(false)
  useEffect(() => {
    set(allowed())
    block(
      Boolean(
        (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl ||
        navigator.doNotTrack === '1',
      ),
    )
  }, [])
  useEffect(() => {
    if (!route || !enabled || !allowed()) return
    let start = performance.now(),
      ms = 0,
      visible = !document.hidden,
      depth = 0,
      finished = false
    function tick() {
      const now = performance.now()
      if (visible) ms += Math.max(0, now - start)
      start = now
      visible = !document.hidden
    }
    function scroll() {
      if (document.hidden) return
      const height = document.documentElement.scrollHeight - innerHeight
      if (height > 0)
        depth = Math.max(depth, Math.min(100, Math.floor((4 * scrollY) / height) * 25))
    }
    const kind = group(route)
    function finish(exit: boolean) {
      if (finished) return
      tick()
      finished = true
      if (ms >= 1000) record(kind, Math.min(1800, Math.floor(ms / 1000)), depth, exit)
    }
    function leave() {
      finish(true)
    }
    function back(e: PageTransitionEvent) {
      if (e.persisted) {
        start = performance.now()
        ms = 0
        depth = 0
        visible = !document.hidden
        finished = false
      }
    }
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('scroll', scroll, { passive: true })
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', back)
    return () => {
      finish(false)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('scroll', scroll)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', back)
    }
  }, [route, enabled])
  if (!route) return null
  return (
    <details className="mx-auto max-w-3xl px-5 py-4 text-sm">
      <summary className="cursor-pointer">
        Optional site feedback · {enabled ? 'sharing in this tab' : 'off'}
      </summary>
      <p className="my-2">
        Share public page categories, visible seconds, scroll depth, page exits, campaign clicks,
        cart additions and checkout starts with this portal. A sign click marks events in this tab
        for 30 minutes. Only daily totals are saved by this feature. Turning it off stops future
        reports. This choice covers this feature only.
      </p>
      {blocked ? (
        <p>Sharing unavailable in this browser.</p>
      ) : (
        <button
          className="rounded border px-3 py-2"
          onClick={() => {
            try {
              sessionStorage.removeItem(ref)
              if (enabled) sessionStorage.removeItem(key)
              else sessionStorage.setItem(key, 'yes')
              set(allowed())
            } catch {
              block(true)
            }
          }}
        >
          {enabled ? 'Stop sharing' : 'Share for this tab'}
        </button>
      )}
    </details>
  )
}
