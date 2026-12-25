'use client'

import React, { useEffect, useState } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

interface ChartRow {
  label: string
  views: number
  visitors?: number
}

interface SiteLogChartsProps {
  days: number
  includeBots: boolean
  scope: 'portal' | 'platform'
  refreshKey?: number
}

/**
 * Cloudflare-style visual traffic analytics panel for /dashboard/admin/site-log.
 *
 * Fetches time-series (`by-day` or `by-hour` for Today), `pages`, and `referrers`
 * in parallel from `/api/site-log/report` and renders:
 *   1. KPI Strip (Total Views, Daily visitor IDs, Top Page, Top Referrer)
 *   2. Traffic Over Time Area Chart (Views + Daily visitor IDs)
 *   3. Top Pages Horizontal Bar Chart
 */
export function SiteLogCharts({
  days,
  includeBots,
  scope,
  refreshKey = 0,
}: SiteLogChartsProps) {
  const [counts,setCounts]=useState<Record<string,number>|null>(null)
  const [series, setSeries] = useState<ChartRow[]>([])
  const [topPages, setTopPages] = useState<ChartRow[]>([])
  const [topReferrers, setTopReferrers] = useState<ChartRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    const loadCharts = async () => {
      setLoading(true)
      const base = new URLSearchParams({
        days: String(days),
        limit: '60',
        ...(includeBots ? { bots: 'true' } : {}),
        ...(scope === 'platform' ? { scope: 'platform' } : {}),
      })
      const timeType = days <= 1 ? 'by-hour' : 'by-day'

      try {
        const [timeRes, pagesRes, refRes, engagement] = await Promise.all([
          fetch(`/api/site-log/report?type=${timeType}&${base}`, { credentials: 'include' }).then((r) =>
            r.ok ? r.json() : { rows: [] },
          ),
          fetch(`/api/site-log/report?type=pages&${base}`, { credentials: 'include' }).then((r) =>
            r.ok ? r.json() : { rows: [] },
          ),
          fetch(`/api/site-log/report?type=referrers&${base}`, { credentials: 'include' }).then((r) =>
            r.ok ? r.json() : { rows: [] },
          ),
          fetch(`/api/site-log/report?type=engagement&${base}`, { credentials:'include' })
            .then(r=>r.ok?r.json():null).catch(()=>null),
        ])
        if (cancelled) return

        setCounts(engagement?.rows?.length===8 ? {...Object.fromEntries(engagement.rows.map((row:ChartRow)=>[row.label,Number(row.views)])),follows:engagement.follows} : null)
        const rawSeries: ChartRow[] = (timeRes.rows || []).map((r: ChartRow) => ({
          label: String(r.label || ''),
          views: Number(r.views || 0),
          visitors: Number(r.visitors || 0),
        }))
        // Ensure chronological ascending order for by-day (which often returns newest-first)
        const orderedSeries =
          timeType === 'by-day' &&
          rawSeries.length > 1 &&
          rawSeries[0].label > rawSeries[rawSeries.length - 1].label
            ? rawSeries.slice().reverse()
            : rawSeries

        setSeries(orderedSeries)
        setTopPages(
          (pagesRes.rows || []).slice(0, 8).map((r: ChartRow) => ({
            label: String(r.label || '/').slice(0, 32),
            views: Number(r.views || 0),
            visitors: Number(r.visitors || 0),
          })),
        )
        setTopReferrers(
          (refRes.rows || []).slice(0, 5).map((r: ChartRow) => ({
            label: String(r.label || 'Direct'),
            views: Number(r.views || 0),
          })),
        )
      } catch {
        if (!cancelled) {
          setCounts(null)
          setSeries([])
          setTopPages([])
          setTopReferrers([])
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void loadCharts()
    return () => {
      cancelled = true
    }
  }, [days, includeBots, scope, refreshKey])

  const totalViews = series.reduce((sum, r) => sum + r.views, 0)
  const totalVisitors = counts?.ids
  const leadingPage = topPages[0]
  const leadingRef = topReferrers[0]

  return (
    <div className="space-y-4">
      {/* Cloudflare-style KPI Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Page Views ({days === 1 ? '24h' : `${days}d`})
          </div>
          <div className="mt-1 text-2xl font-bold text-foreground">
            {loading ? '—' : totalViews.toLocaleString()}
          </div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">
            {includeBots ? 'Includes known crawlers' : 'Known crawlers excluded'}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Daily visitor IDs
          </div>
          <div className="mt-1 text-2xl font-bold text-sky-500">
            {loading || totalVisitors == null ? '—' : totalVisitors.toLocaleString()}
          </div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">
            Rotates daily · one count per portal
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Top Page
          </div>
          <div
            className="mt-1 truncate font-mono text-sm font-semibold text-foreground"
            title={leadingPage?.label || '—'}
          >
            {loading ? '—' : leadingPage?.label || '—'}
          </div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">
            {leadingPage ? `${leadingPage.views.toLocaleString()} views` : 'No traffic yet'}
          </div>
        </div>

        <div className="rounded-lg border border-border bg-card p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
            Top Referrer
          </div>
          <div
            className="mt-1 truncate text-sm font-semibold text-foreground"
            title={leadingRef?.label || 'Direct'}
          >
            {loading ? '—' : leadingRef?.label || 'Direct'}
          </div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">
            {leadingRef ? `${leadingRef.views.toLocaleString()} views` : 'Direct traffic'}
          </div>
        </div>
      </div>

      <section className="rounded-xl border bg-card p-4">
        <h2 className="font-semibold">How far did visitors get?</h2>
        {loading ? <p>Checking paths…</p> : !counts ? <p>Engagement unavailable</p> :
        <dl className="my-3 grid grid-cols-2 gap-3 md:grid-cols-4">
          {[
            ['Multiple pages',counts.multi.toLocaleString()],
            ['Multiple pages spanning 30s+',counts.engaged.toLocaleString()],
            ['Fast repeat pairs',counts.pairs.toLocaleString()],
            ['Shop then product',counts.onward+' of '+counts.shops],
            ['Design preview IDs',counts.previews.toLocaleString()],
            ['Preview then story',counts.readers+' of '+counts.previews],
            ...(counts.follows!=null?[['Following now (accounts)',counts.follows.toLocaleString()]]:[]),
          ].map(([label,value])=><div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-xl font-semibold">{value}</dd></div>)}
        </dl>}
        <p className="text-xs text-muted-foreground">These counts use daily IDs, which change at midnight UTC. They cannot identify returning people or measure reading time. Fast pairs are exactly two hits to one path within five seconds. They can indicate reloads, duplicate tracking or automation. Shop progression requires a later product view on the same portal.</p>
      </section>
      {/* Visual Graphs Row */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Main Area Chart: Traffic Over Time (2 cols) */}
        <div className="rounded-lg border border-border bg-card p-4 lg:col-span-2">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Traffic Over Time ({days <= 1 ? 'Hourly' : `Last ${days} Days`})
              </h2>
              <p className="text-[11px] text-muted-foreground">
                Page views (emerald) vs distinct IDs per interval (sky)
              </p>
            </div>
          </div>
          {loading ? (
            <div className="flex h-56 items-center justify-center text-xs text-muted-foreground">
              Loading traffic graph…
            </div>
          ) : series.length === 0 ? (
            <div className="flex h-56 items-center justify-center text-xs text-muted-foreground">
              No visits recorded in this window.
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <defs>
                    <linearGradient id="siteLogViewsGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="siteLogVisitorsGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.15)" />
                  <XAxis
                    dataKey="label"
                    tick={{ fontSize: 10, fill: '#94a3b8' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    tick={{ fontSize: 10, fill: '#94a3b8' }}
                    tickLine={false}
                    axisLine={false}
                    allowDecimals={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#09090b',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#f8fafc',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="views"
                    name="Page Views"
                    stroke="#10b981"
                    strokeWidth={2}
                    fill="url(#siteLogViewsGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="visitors"
                    name="IDs in interval"
                    stroke="#38bdf8"
                    strokeWidth={2}
                    fill="url(#siteLogVisitorsGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Top Pages Bar Chart (1 col) */}
        <div className="rounded-lg border border-border bg-card p-4">
          <div className="mb-3">
            <h2 className="text-sm font-semibold text-foreground">Top Pages</h2>
            <p className="text-[11px] text-muted-foreground">Most visited routes</p>
          </div>
          {loading ? (
            <div className="flex h-56 items-center justify-center text-xs text-muted-foreground">
              Loading…
            </div>
          ) : topPages.length === 0 ? (
            <div className="flex h-56 items-center justify-center text-xs text-muted-foreground">
              No page data yet.
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topPages}
                  layout="vertical"
                  margin={{ top: 4, right: 12, left: 4, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" horizontal={false} />
                  <XAxis
                    type="number"
                    tick={{ fontSize: 10, fill: '#94a3b8' }}
                    tickLine={false}
                    axisLine={false}
                    allowDecimals={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={96}
                    tick={{ fontSize: 10, fill: '#94a3b8' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#09090b',
                      border: '1px solid rgba(255,255,255,0.12)',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#f8fafc',
                    }}
                  />
                  <Bar dataKey="views" name="Views" fill="#f59e0b" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
