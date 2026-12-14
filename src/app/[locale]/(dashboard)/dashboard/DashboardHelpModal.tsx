'use client'

import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { APP_MAP_ENTRIES, type AppMapEntry } from '@/lib/learn/appMapManifest'

const STORAGE_PREFIX = 'angelos.help.seen.v1.'
const STORAGE_GLOBAL_DISMISSED = 'angelos.help.globalDismissed.v1'
const STORAGE_AUTOPOP = 'angelos.help.autoPop.v1'

function matchEntryForPath(rawPathname: string): AppMapEntry {
  const clean = (rawPathname || '').replace(/^\/[a-z]{2}(?=\/|$)/i, '') || '/dashboard'
  // Exact match first
  const exact = APP_MAP_ENTRIES.find((e) => e.route === clean)
  if (exact) return exact
  // Longest prefix match (ignoring bare '/dashboard' unless nothing more specific matches)
  const candidates = APP_MAP_ENTRIES.filter(
    (e) =>
      e.route.startsWith('/dashboard') &&
      e.route !== '/dashboard' &&
      (clean === e.route || clean.startsWith(`${e.route}/`)),
  ).sort((a, b) => b.route.length - a.route.length)
  if (candidates[0]) return candidates[0]
  return APP_MAP_ENTRIES.find((e) => e.route === '/dashboard') || APP_MAP_ENTRIES[0]!
}

function cleanMarkdownInline(text: string): string {
  return text.replace(/\*\*(.*?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1')
}

export function DashboardHelpModal({ prefix }: { prefix: string }) {
  const pathname = usePathname() || '/dashboard'
  const entry = useMemo(() => matchEntryForPath(pathname), [pathname])
  const [open, setOpen] = useState(false)
  // Default: auto-pop ONCE globally; after first dismissal, stays quiet unless user enables Auto-Tips
  const [autoPop, setAutoPop] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      setAutoPop(window.localStorage.getItem(STORAGE_AUTOPOP) === '1')
    } catch {
      /* ignore */
    }
  }, [])

  // Auto-open: ONLY if (a) user has never dismissed the global first-time help once, OR
  // (b) user explicitly opted INTO "Auto-Tips on new screens" and hasn't seen this screen yet.
  useEffect(() => {
    if (!entry || typeof window === 'undefined') return
    if (pathname.includes('/dashboard/learn')) return
    try {
      const globalDismissed = window.localStorage.getItem(STORAGE_GLOBAL_DISMISSED) === '1'
      const wantsAutoPop = window.localStorage.getItem(STORAGE_AUTOPOP) === '1'
      const seenThisScreen = window.localStorage.getItem(`${STORAGE_PREFIX}${entry.id}`) === '1'
      if (!globalDismissed || (wantsAutoPop && !seenThisScreen)) {
        setOpen(true)
      }
    } catch {
      /* ignore storage errors */
    }
  }, [entry, pathname])

  const toggleAutoPop = () => {
    const next = !autoPop
    setAutoPop(next)
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_AUTOPOP, next ? '1' : '0')
      } catch {
        /* ignore */
      }
    }
  }

  const dismiss = () => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_GLOBAL_DISMISSED, '1')
        if (entry) window.localStorage.setItem(`${STORAGE_PREFIX}${entry.id}`, '1')
      } catch {
        /* ignore */
      }
    }
    setOpen(false)
  }

  // Close on Escape
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, entry])

  return (
    <>
      <div className="inline-flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={`About ${entry.title} (Help)`}
          aria-label={`Help for ${entry.title}`}
          className="inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-mono font-bold transition-colors hover:opacity-90"
          style={{
            borderColor: 'rgba(245, 166, 35, 0.55)',
            background: 'rgba(245, 166, 35, 0.16)',
            color: 'var(--lcars-amber)',
          }}
        >
          <span
            className="flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-extrabold"
            style={{ background: 'var(--lcars-amber)', color: '#0a0a14' }}
          >
            ?
          </span>
          <span>Help</span>
        </button>
        <button
          type="button"
          onClick={toggleAutoPop}
          title={
            autoPop
              ? 'Auto-Tips ON: click to stop auto-opening help on newly visited screens'
              : 'Auto-Tips OFF: click to auto-show help when visiting new screens'
          }
          aria-pressed={autoPop}
          className="hidden sm:inline-flex h-7 items-center gap-1 rounded-full border px-2 text-[10px] font-mono font-semibold transition-colors hover:opacity-90"
          style={{
            borderColor: autoPop ? 'rgba(34, 204, 136, 0.5)' : 'rgba(148, 163, 184, 0.35)',
            background: autoPop ? 'rgba(34, 204, 136, 0.14)' : 'rgba(148, 163, 184, 0.08)',
            color: autoPop ? '#34d399' : '#94a3b8',
          }}
        >
          <span>{autoPop ? '● Tips' : '○ Tips'}</span>
        </button>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={dismiss}
          role="dialog"
          aria-modal="true"
          aria-labelledby="dashboard-help-title"
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border shadow-2xl text-slate-100"
            style={{
              background: '#0f172a',
              borderColor: 'rgba(245, 166, 35, 0.45)',
              color: '#f1f5f9',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Bar */}
            <div
              className="flex items-center justify-between px-5 py-3.5"
              style={{
                background: 'linear-gradient(90deg, rgba(245,166,35,0.22), rgba(56,189,248,0.14))',
                borderBottom: '1px solid rgba(245, 166, 35, 0.25)',
              }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                  style={{ background: 'var(--lcars-amber)', color: '#0a0a14' }}
                >
                  ?
                </span>
                <h2
                  id="dashboard-help-title"
                  className="truncate text-sm font-semibold text-slate-100"
                >
                  {entry.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={dismiss}
                aria-label="Close help"
                className="rounded-md px-2 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
              >
                ✕
              </button>
            </div>

            {/* Body */}
            <div className="max-h-[70vh] overflow-y-auto px-5 py-4 space-y-4 text-sm text-slate-200">
              <div>
                <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-amber-400">
                  What is this?
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-100">
                  {cleanMarkdownInline(entry.summary)}
                </p>
              </div>

              {entry.capabilities.length > 0 && (
                <div>
                  <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-emerald-400">
                    What you can do here
                  </div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-300">
                    {entry.capabilities.slice(0, 5).map((cap) => (
                      <li key={cap}>{cleanMarkdownInline(cap)}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div
                className="rounded-lg border p-3 text-xs leading-relaxed text-slate-200"
                style={{
                  borderColor: 'rgba(56, 189, 248, 0.35)',
                  background: 'rgba(56, 189, 248, 0.12)',
                }}
              >
                <span className="font-semibold text-sky-300">Pro Tip:</span> You can also ask{' '}
                <strong className="text-white">LEO</strong> directly in chat — LEO sees your active
                screen and can run most actions here conversationally.
              </div>
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-700/80 px-5 py-3">
              <Link
                href={`${prefix}/dashboard/learn?surface=${encodeURIComponent(entry.id)}`}
                onClick={dismiss}
                className="text-xs font-medium text-sky-400 hover:underline"
              >
                Explore full guide in /dashboard/learn →
              </Link>
              <button
                type="button"
                onClick={dismiss}
                className="rounded-lg px-4 py-1.5 text-xs font-bold transition-opacity hover:opacity-90"
                style={{ background: 'var(--lcars-amber)', color: '#0a0a14' }}
              >
                Got it!
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
