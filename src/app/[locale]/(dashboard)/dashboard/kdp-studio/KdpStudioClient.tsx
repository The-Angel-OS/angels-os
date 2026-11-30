'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  BookOpen,
  Sparkles,
  Image as ImageIcon,
  Download,
  ShoppingBag,
  Loader2,
  RefreshCw,
  CheckCircle2,
  FileText,
  ExternalLink,
} from 'lucide-react'
import {
  KDP_NICHE_PRESETS,
  calculateKdpCoverDimensions,
  type KdpBookProject,
} from '@/lib/kdp/kdpStudio'

export const KdpStudioClient: React.FC = () => {
  const [projects, setProjects] = useState<KdpBookProject[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // New book planner form state
  const [presetId, setPresetId] = useState(KDP_NICHE_PRESETS[0]!.id)
  const [customTheme, setCustomTheme] = useState('')
  const [targetAudience, setTargetAudience] = useState(KDP_NICHE_PRESETS[0]!.targetAudience)
  const [designCount, setDesignCount] = useState(12)
  const [includeBlankBacks, setIncludeBlankBacks] = useState(true)
  const [isPlanning, setIsPlanning] = useState(false)

  // Generation & publishing state
  const [generatingKey, setGeneratingKey] = useState<string | null>(null)
  const [isPublishing, setIsPublishing] = useState(false)
  const [priceUsd, setPriceUsd] = useState('9.99')

  useEffect(() => {
    fetch('/api/kdp-ops/projects', { credentials: 'include' })
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data?.projects)) {
          setProjects(data.projects)
          if (data.projects[0]) setActiveId(data.projects[0].id)
        }
      })
      .catch(() => setError('Could not load KDP Studio projects.'))
      .finally(() => setLoading(false))
  }, [])

  const activeProject = projects.find((p) => p.id === activeId) || null
  const activeDims = activeProject
    ? calculateKdpCoverDimensions({
        designCount: activeProject.pages.length,
        includeBlankBacks: activeProject.includeBlankBacks,
        trimWidthIn: activeProject.trimWidthIn,
        trimHeightIn: activeProject.trimHeightIn,
      })
    : null

  const handleSelectPreset = (id: string) => {
    setPresetId(id)
    const found = KDP_NICHE_PRESETS.find((p) => p.id === id)
    if (found) setTargetAudience(found.targetAudience)
  }

  const handleArchitectBook = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsPlanning(true)
    setError(null)
    try {
      const res = await fetch('/api/kdp-ops/plan', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          presetId,
          theme: customTheme.trim() || undefined,
          targetAudience: targetAudience.trim() || undefined,
          designCount,
          includeBlankBacks,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.project) {
        setError(data?.error || 'Could not create book plan.')
        return
      }
      setProjects((prev) => [data.project, ...prev])
      setActiveId(data.project.id)
      setCustomTheme('')
    } catch {
      setError('Network error while drafting book plan.')
    } finally {
      setIsPlanning(false)
    }
  }

  const handleGenerate = async (pageIndex: number | 'cover') => {
    if (!activeProject || generatingKey) return
    const key = `${activeProject.id}:${pageIndex}`
    setGeneratingKey(key)
    setError(null)
    try {
      const res = await fetch('/api/kdp-ops/generate-page', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: activeProject.id, pageIndex }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.project) {
        setError(data?.error || 'Illustration generation failed.')
        return
      }
      setProjects((prev) => prev.map((p) => (p.id === data.project.id ? data.project : p)))
    } catch {
      setError('Network error while generating artwork.')
    } finally {
      setGeneratingKey(null)
    }
  }

  const handlePublishDigital = async () => {
    if (!activeProject || isPublishing) return
    setIsPublishing(true)
    setError(null)
    try {
      const res = await fetch('/api/kdp-ops/publish-product', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: activeProject.id,
          priceUsd: Number(priceUsd) || 9.99,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.project) {
        setError(data?.error || 'Could not publish digital edition.')
        return
      }
      setProjects((prev) => prev.map((p) => (p.id === data.project.id ? data.project : p)))
    } catch {
      setError('Network error while publishing digital product.')
    } finally {
      setIsPublishing(false)
    }
  }

  return (
    <div className="space-y-6 p-2 sm:p-4 max-w-6xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-primary mb-2">
            <BookOpen className="h-3.5 w-3.5" />
            Sprint J · Amazon KDP &amp; Digital Storefront
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
            KDP &amp; Coloring Book Studio
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Let LEO architect a coloring book niche, batch-generate crisp black-and-white line art via Google Imagen, export KDP print-ready PDFs, and publish a digital edition straight to your storefront.
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {/* Step 1: LEO Book Architect Form */}
      <form
        onSubmit={handleArchitectBook}
        className="rounded-2xl border border-border bg-card/80 p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-foreground">
          <Sparkles className="h-4 w-4 text-primary" />
          1. LEO Book Architect &amp; Niche Planner
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
              Niche Preset
            </label>
            <select
              value={presetId}
              onChange={(e) => handleSelectPreset(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            >
              {KDP_NICHE_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
              Custom Theme (Optional)
            </label>
            <input
              type="text"
              value={customTheme}
              onChange={(e) => setCustomTheme(e.target.value)}
              placeholder="e.g. Vintage Lighthouses & Harbors"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
              Target Audience
            </label>
            <input
              type="text"
              value={targetAudience}
              onChange={(e) => setTargetAudience(e.target.value)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
              Designs ({designCount} designs)
            </label>
            <input
              type="number"
              min={4}
              max={40}
              value={designCount}
              onChange={(e) => setDesignCount(Number(e.target.value) || 12)}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={includeBlankBacks}
              onChange={(e) => setIncludeBlankBacks(e.target.checked)}
              className="rounded border-border"
            />
            Insert blank reverse pages (prevents alcohol marker bleed-through on KDP paper)
          </label>

          <button
            type="submit"
            disabled={isPlanning}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            {isPlanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {isPlanning ? 'LEO is Architecting Book...' : 'Draft New Book With LEO'}
          </button>
        </div>
      </form>

      {/* Project Selector */}
      {loading ? (
        <div className="py-12 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading KDP Studio...
        </div>
      ) : projects.length > 0 && activeProject && activeDims ? (
        <div className="space-y-6">
          {projects.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              {projects.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setActiveId(p.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    p.id === activeProject.id
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {p.title}
                </button>
              ))}
            </div>
          )}

          {/* Active Book Metadata + KDP Export & Storefront Bar */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 rounded-2xl border border-border bg-card/80 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-bold text-foreground">{activeProject.title}</h2>
                  <p className="text-sm text-muted-foreground">{activeProject.subtitle}</p>
                </div>
                <span className="rounded-full bg-emerald-500/10 border border-emerald-500/20 px-3 py-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  {activeProject.pages.filter((p) => p.imageUrl).length}/{activeProject.pages.length} Pages Generated
                </span>
              </div>

              <p className="text-xs text-foreground/90 leading-relaxed">{activeProject.blurb}</p>

              <div className="flex flex-wrap gap-1.5">
                {activeProject.keywords.map((kw) => (
                  <span
                    key={kw}
                    className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                  >
                    {kw}
                  </span>
                ))}
              </div>

              {/* KDP Spec Telemetry */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-border/60 text-xs">
                <div className="rounded-lg bg-muted/40 p-2.5">
                  <div className="text-muted-foreground">Interior Pages</div>
                  <div className="font-bold text-foreground">{activeDims.totalInteriorPages} pp</div>
                </div>
                <div className="rounded-lg bg-muted/40 p-2.5">
                  <div className="text-muted-foreground">Trim Size</div>
                  <div className="font-bold text-foreground">
                    {activeProject.trimWidthIn}&quot; × {activeProject.trimHeightIn}&quot;
                  </div>
                </div>
                <div className="rounded-lg bg-muted/40 p-2.5">
                  <div className="text-muted-foreground">Exact KDP Spine</div>
                  <div className="font-bold text-foreground">{activeDims.spineWidthIn}&quot;</div>
                </div>
                <div className="rounded-lg bg-muted/40 p-2.5">
                  <div className="text-muted-foreground">Full Wrap Cover</div>
                  <div className="font-bold text-foreground">
                    {activeDims.fullWidthIn}&quot; × {activeDims.fullHeightIn}&quot;
                  </div>
                </div>
              </div>

              {/* Export & Dual Monetization Actions */}
              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <a
                  href={`/api/kdp-ops/export-pdf?projectId=${encodeURIComponent(activeProject.id)}&kind=interior`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
                >
                  <Download className="h-3.5 w-3.5" />
                  KDP Interior PDF
                </a>
                <a
                  href={`/api/kdp-ops/export-pdf?projectId=${encodeURIComponent(activeProject.id)}&kind=cover`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  <Download className="h-3.5 w-3.5" />
                  KDP Full-Wrap Cover PDF
                </a>
                <a
                  href={`/api/kdp-ops/export-pdf?projectId=${encodeURIComponent(activeProject.id)}&kind=metadata`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  <FileText className="h-3.5 w-3.5" />
                  KDP Metadata JSON
                </a>
              </div>
            </div>

            {/* Cover Artwork + 1-Click Storefront Publish Card */}
            <div className="lg:col-span-4 rounded-2xl border border-border bg-card/80 p-5 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Front Cover Art
                  </span>
                  <button
                    type="button"
                    onClick={() => handleGenerate('cover')}
                    disabled={Boolean(generatingKey)}
                    className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-[11px] font-semibold hover:bg-muted disabled:opacity-50"
                  >
                    {generatingKey === `${activeProject.id}:cover` ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3 w-3" />
                    )}
                    {activeProject.coverImageUrl ? 'Regenerate' : 'Generate Cover'}
                  </button>
                </div>

                <div className="aspect-[3/4] w-full rounded-xl border border-border bg-muted/30 overflow-hidden flex items-center justify-center">
                  {activeProject.coverImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={activeProject.coverImageUrl}
                      alt={activeProject.title}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="text-center p-4 text-xs text-muted-foreground space-y-1">
                      <ImageIcon className="h-8 w-8 mx-auto opacity-40" />
                      <p>Generate full-color KDP cover art</p>
                    </div>
                  )}
                </div>
              </div>

              {/* 1-Click Publish Digital Edition */}
              <div className="border-t border-border pt-3 space-y-2">
                {activeProject.publishedProductSlug ? (
                  <Link
                    href={`/products/${activeProject.publishedProductSlug}`}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:opacity-90"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Live on Your Storefront
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                ) : (
                  <div className="flex items-center gap-2">
                    <div className="flex items-center rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs">
                      <span className="text-muted-foreground mr-1">$</span>
                      <input
                        type="text"
                        value={priceUsd}
                        onChange={(e) => setPriceUsd(e.target.value)}
                        className="w-12 bg-transparent font-semibold text-foreground focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handlePublishDigital}
                      disabled={isPublishing}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                    >
                      {isPublishing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShoppingBag className="h-3.5 w-3.5" />
                      )}
                      Publish Digital Edition
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Step 2: Interior Coloring Pages Grid */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
              2. Interior Coloring Pages (Pure Black-and-White Line Art)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {activeProject.pages.map((page) => {
                const isGen = generatingKey === `${activeProject.id}:${page.index}`
                return (
                  <div
                    key={page.index}
                    className="rounded-xl border border-border bg-card p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-foreground truncate">
                          #{page.index} · {page.title}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleGenerate(page.index)}
                          disabled={Boolean(generatingKey)}
                          className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[11px] font-semibold hover:bg-muted disabled:opacity-50 shrink-0"
                        >
                          {isGen ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                          {page.imageUrl ? 'Regen' : 'Generate'}
                        </button>
                      </div>

                      <div className="aspect-[85/110] w-full rounded-lg border border-border bg-white overflow-hidden flex items-center justify-center">
                        {page.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={page.imageUrl}
                            alt={page.title}
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <div className="p-4 text-center text-[11px] text-slate-500">
                            Click <strong>Generate</strong> to render crisp 300-DPI line art
                          </div>
                        )}
                      </div>
                    </div>

                    <p className="text-[11px] text-muted-foreground line-clamp-2">{page.prompt}</p>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
          Pick a niche above and click <strong>Draft New Book With LEO</strong> to start your first Amazon KDP coloring book.
        </div>
      )}
    </div>
  )
}
