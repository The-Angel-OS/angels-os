'use client'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { journeyKey, publicRoute, readTest } from '@/services/journeys'

// Enabled only in the tab where a manager explicitly starts a local walkthrough.
export function Walkthrough() {
  const [active, setActive] = useState(false)
  const path = usePathname()
  useEffect(() => {
    try {
      const list = readTest(sessionStorage.getItem(journeyKey))
      const route = publicRoute(path || '')
      setActive(Boolean(list))
      if (!route || !list || list.length >= 60) return
      const step = { path: route, ms: 0 }
      list.push(step)
      let start = performance.now()
      let visible = document.visibilityState === 'visible'
      function update() {
        const now = performance.now()
        if (visible) step.ms += Math.max(0, Math.round(now - start))
        start = now
        visible = document.visibilityState === 'visible'
        try {
          if (sessionStorage.getItem(journeyKey) !== null)
            sessionStorage.setItem(journeyKey, JSON.stringify(list))
        } catch {}
      }
      update()
      function hide() {
        update()
        visible = false
      }
      document.addEventListener('visibilitychange', update)
      window.addEventListener('pagehide', hide)
      window.addEventListener('pageshow', update)
      return () => {
        hide()
        document.removeEventListener('visibilitychange', update)
        window.removeEventListener('pagehide', hide)
        window.removeEventListener('pageshow', update)
      }
    } catch {}
  }, [path])
  return active ? (
    <a
      className="fixed bottom-4 left-4 z-50 rounded-full bg-slate-900 px-4 py-2 text-sm text-white"
      href="/dashboard/admin/site-log"
    >
      Walkthrough · back to Site Log
    </a>
  ) : null
}
