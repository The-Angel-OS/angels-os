'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { Clock, MapPin, X } from 'lucide-react'
import { OldWorldAtlas, type AtlasArchiveData, type AtlasPlace } from '@/components/OldWorldAtlas'
import uapArchiveData from '@/data/uap-archive.json'

type UapTimeRange = 'all' | '24h' | '7d' | '30d' | '2020s' | 'historic'

const TIME_RANGE_OPTIONS: ReadonlyArray<{ id: UapTimeRange; label: string }> = [
  { id: 'all', label: 'All Time' },
  { id: '24h', label: 'Last 24h' },
  { id: '7d', label: '7 Days' },
  { id: '30d', label: '30 Days' },
  { id: '2020s', label: '2020s' },
  { id: 'historic', label: 'Historic (<2000)' },
]

export const UAPGlobeAtlas: React.FC = () => {
  const staticData: AtlasArchiveData = useMemo(() => {
    const rawIncidents = (uapArchiveData.incidents || []) as Array<{
      id: string
      slug: string
      title: string
      category: string
      date: string
      year: number
      location: {
        name: string
        city: string
        state: string
        country: string
        latitude: number
        longitude: number
      }
      witnesses: string[]
      militaryUnits: string[]
      classification: string
      officialNarrative: string
      investigativeHypothesis: string
      anomalies: string[]
      sources: Array<{ title: string; url: string }>
    }>

    const places = rawIncidents.map((inc) => ({
      id: inc.id,
      name: `${inc.title} (${inc.year})`,
      city: inc.location.city || null,
      state: inc.location.state || null,
      country: inc.location.country || null,
      latitude: String(inc.location.latitude),
      longitude: String(inc.location.longitude),
      category: inc.category.replace(/_/g, ' ').toUpperCase(),
      existence: inc.classification,
      construction: String(inc.year),
      photo: null,
      sourceUrl: inc.sources?.[0]?.url || 'https://uap.spacesangels.com',
      description: `[${inc.classification}] ${inc.investigativeHypothesis}\n\n• Key Witnesses: ${inc.witnesses.join(', ')}\n• Military Units: ${inc.militaryUnits.join(', ')}\n• Anomalies: ${inc.anomalies.join('; ')}\n\nOfficial Statement: ${inc.officialNarrative}`,
      status: 'current',
    }))

    return {
      asOf: new Date().toISOString(),
      places,
      episodes: [],
      appearances: [],
      fires: [],
      dashboard: {
        platforms: [],
        views: [],
        latestVideo: null,
        latestPost: null,
      },
    }
  }, [])

  const [liveData, setLiveData] = useState<AtlasArchiveData>(staticData)
  const [timeRange, setTimeRange] = useState<UapTimeRange>('all')
  const [locationQuery, setLocationQuery] = useState('')

  useEffect(() => {
    fetch('/api/geo-posts?tenant=uap&limit=250')
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { places?: AtlasPlace[]; asOf?: string } | null) => {
        if (json?.places && json.places.length > 0) {
          setLiveData((prev) => ({
            ...prev,
            asOf: json.asOf || prev.asOf,
            places: json.places!,
          }))
        }
      })
      .catch(() => {})
  }, [])

  const filteredData: AtlasArchiveData = useMemo(() => {
    const loc = locationQuery.trim().toLowerCase()
    if (timeRange === 'all' && !loc) return liveData
    const nowMs = Date.now()
    const filteredPlaces = liveData.places.filter((p) => {
      if (loc) {
        const hay = `${p.name} ${p.city || ''} ${p.state || ''} ${p.country || ''} ${p.category || ''}`.toLowerCase()
        if (!hay.includes(loc)) return false
      }
      if (timeRange !== 'all') {
        const rawDate = String(p.construction || (p as { publishedOn?: string }).publishedOn || '')
        const yearMatch = rawDate.match(/\b(1[0-9]{3}|20[0-9]{2})\b/)
        const parsedMs = Date.parse(rawDate)
        if (timeRange === '24h') return Number.isFinite(parsedMs) && nowMs - parsedMs <= 86400_000
        if (timeRange === '7d') return Number.isFinite(parsedMs) && nowMs - parsedMs <= 7 * 86400_000
        if (timeRange === '30d') return Number.isFinite(parsedMs) && nowMs - parsedMs <= 30 * 86400_000
        if (timeRange === '2020s') return yearMatch ? Number(yearMatch[1]) >= 2020 : false
        if (timeRange === 'historic') return yearMatch ? Number(yearMatch[1]) < 2000 : false
      }
      return true
    })
    return { ...liveData, places: filteredPlaces }
  }, [liveData, timeRange, locationQuery])

  return (
    <div className="w-full space-y-3">
      {/* Tactical Time & Location Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-700/60 bg-slate-950/90 px-3.5 py-2.5 text-xs text-slate-200 shadow-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 mr-1 font-mono text-[10px] font-bold uppercase tracking-wider text-sky-400">
            <Clock className="h-3 w-3" />
            Time
          </span>
          {TIME_RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTimeRange(opt.id)}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                timeRange === opt.id
                  ? 'bg-sky-500 text-slate-950'
                  : 'border border-slate-700 bg-slate-900 text-slate-300 hover:border-sky-500/50 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <MapPin className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-sky-400" />
            <input
              type="search"
              value={locationQuery}
              onChange={(e) => setLocationQuery(e.target.value)}
              placeholder="Filter location (e.g. LAX, NM, Colombia)..."
              className="h-7 w-56 rounded-full border border-slate-700 bg-slate-900 pl-8 pr-7 text-[11px] text-white placeholder:text-slate-400 focus:border-sky-400 focus:outline-none"
            />
            {locationQuery && (
              <button
                type="button"
                onClick={() => setLocationQuery('')}
                aria-label="Clear location filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <span className="font-mono text-[11px] text-slate-400">
            {filteredData.places.length} / {liveData.places.length} pins
          </span>
        </div>
      </div>

      <OldWorldAtlas
        initialData={filteredData}
        showExcavationHero={false}
        showAudienceMonitor={false}
        showGlobeAndRecon={true}
        showCityScanner={false}
        allowFullscreen={true}
        mode="uap"
        title="ORBITAL RECON // GLOBAL UAP DECLASSIFIED ATLAS"
        subtitle="Interactive 3D Spy-Satellite Globe, Declassified Radar Intercepts, Crash Retrievals & Whistleblower Dossiers"
        missionBrief="ORBITAL RECON // DECLASSIFIED DISCLOSURE & TELEMETRY ARCHIVE"
        searchPlaceholder="Search declassified incidents, crash sites, radar locks, witnesses..."
      />
    </div>
  )
}
