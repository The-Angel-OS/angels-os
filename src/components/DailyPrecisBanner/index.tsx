'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Play, Radio, Sparkles } from 'lucide-react'
import { formatTimestamp } from '@/utilities/transcriptUtils'
import { normalizePostVideoMeta, type VideoClipPointer } from '@/utilities/videoMeta'

interface PrecisDoc {
  id?: number | string
  slug?: string
  title?: string
  publishedOn?: string | null
  meta?: { description?: string | null }
  videoMeta?: Record<string, unknown> | null
}

export interface DailyPrecisBannerProps {
  tenantSlug?: string
  className?: string
}

/**
 * Above-the-fold Daily Précis Briefing Card.
 *
 * Fetches the latest published `daily-precis` Post for the active tenant via the
 * lean `/api/archive-feed` endpoint and renders direct timestamped jump links into
 * today's harvested video highlights. Silently hides if no Précis exists yet.
 */
export const DailyPrecisBanner: React.FC<DailyPrecisBannerProps> = ({
  tenantSlug = 'uap',
  className = '',
}) => {
  const [precis, setPrecis] = useState<PrecisDoc | null>(null)
  const [clips, setClips] = useState<VideoClipPointer[]>([])

  useEffect(() => {
    let cancelled = false
    async function loadLatestPrecis() {
      try {
        const sp = new URLSearchParams({
          tenant: tenantSlug,
          q: 'daily-precis',
          limit: '3',
        })
        const res = await fetch(`/api/archive-feed?${sp.toString()}`, {
          headers: { Accept: 'application/json' },
        })
        if (!res.ok) return
        const json = (await res.json()) as { docs?: PrecisDoc[] }
        const docs = Array.isArray(json.docs) ? json.docs : []
        const latest =
          docs.find((d) => {
            const vm = normalizePostVideoMeta(d.videoMeta)
            return Boolean(vm?.isDailyPrecis) || String(d.slug || '').startsWith('daily-precis')
          }) || null
        if (!cancelled && latest) {
          const vm = normalizePostVideoMeta(latest.videoMeta)
          setPrecis(latest)
          setClips(vm?.clips ?? [])
        }
      } catch {
        // Non-fatal: banner stays hidden if feed is unavailable
      }
    }
    void loadLatestPrecis()
    return () => {
      cancelled = true
    }
  }, [tenantSlug])

  if (!precis?.slug) return null

  const summary =
    normalizePostVideoMeta(precis.videoMeta)?.hookSummary ||
    precis.meta?.description ||
    'Daily consolidated briefing of today’s highest-signal UAP & anomaly clips.'

  const formattedDate = precis.publishedOn
    ? new Date(precis.publishedOn).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : null

  return (
    <section
      aria-label="Daily Précis Briefing"
      className={`mb-6 rounded-2xl border border-sky-500/30 bg-gradient-to-br from-slate-950 via-slate-900 to-sky-950/80 p-5 text-slate-100 shadow-lg ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-sky-300">
            <Radio className="h-3 w-3 animate-pulse" />
            Daily Précis
          </span>
          {formattedDate && (
            <span className="text-xs font-mono text-slate-400">{formattedDate}</span>
          )}
          {clips.length > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-medium text-slate-200">
              <Sparkles className="h-3 w-3 text-amber-300" />
              {clips.length} {clips.length === 1 ? 'Clip Framed' : 'Clips Framed'}
            </span>
          )}
        </div>

        <Link
          href={`/posts/${precis.slug}`}
          className="inline-flex items-center gap-1.5 rounded-full bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-sky-400"
        >
          Read Full Briefing
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="mt-3">
        <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">
          <Link href={`/posts/${precis.slug}`} className="hover:text-sky-300 transition">
            {precis.title}
          </Link>
        </h2>
        <p className="mt-1.5 max-w-3xl text-sm text-slate-300 leading-relaxed">{summary}</p>
      </div>

      {clips.length > 0 && (
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {clips.slice(0, 6).map((clip, idx) => {
            const href = clip.sourceUrl?.startsWith('/')
              ? clip.sourceUrl
              : `/posts/${precis.slug}`
            return (
              <Link
                key={`${clip.title}-${idx}`}
                href={href}
                className="group flex items-start gap-2.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 transition hover:border-sky-400/50 hover:bg-white/10"
              >
                <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-sky-300 group-hover:bg-sky-400 group-hover:text-slate-950 transition">
                  <Play className="h-2.5 w-2.5 fill-current" />
                  {clip.startSec > 0 ? formatTimestamp(clip.startSec) : 'CLIP'}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold text-white group-hover:text-sky-200">
                    {clip.title}
                  </div>
                  {clip.summary && (
                    <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">
                      {clip.summary}
                    </div>
                  )}
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </section>
  )
}
