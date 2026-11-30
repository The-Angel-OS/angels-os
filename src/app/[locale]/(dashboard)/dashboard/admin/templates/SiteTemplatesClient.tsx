'use client'

import React, { useState } from 'react'
import type { PortalBlueprint } from '@/endpoints/template-ops'

export function SiteTemplatesClient() {
  const [exporting, setExporting] = useState(false)
  const [exported, setExported] = useState<PortalBlueprint | null>(null)
  const [jsonInput, setJsonInput] = useState('')
  const [overwriteExisting, setOverwriteExisting] = useState(false)
  const [applying, setApplying] = useState(false)
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const handleExport = async () => {
    setExporting(true)
    setStatusMsg(null)
    try {
      const res = await fetch('/api/template-ops/export', { method: 'POST' })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json.blueprint) {
        setStatusMsg({ kind: 'err', text: json?.message || `Export failed (HTTP ${res.status})` })
        return
      }
      const bp = json.blueprint as PortalBlueprint
      setExported(bp)
      setJsonInput(JSON.stringify(bp, null, 2))
      setStatusMsg({
        kind: 'ok',
        text: `Exported ${bp.pages.length} page(s) and ${bp.spaces.length} space(s) — checksum ${bp.checksum.slice(0, 12)}…`,
      })
    } catch (err) {
      setStatusMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Network error' })
    } finally {
      setExporting(false)
    }
  }

  const handleDownload = () => {
    if (!exported) return
    const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${exported.sourcePortal.slug}-blueprint.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setJsonInput(reader.result)
        setStatusMsg({ kind: 'ok', text: `Loaded "${file.name}" — ready to apply.` })
      }
    }
    reader.readAsText(file)
  }

  const handleApply = async () => {
    setStatusMsg(null)
    let parsed: unknown
    try {
      parsed = JSON.parse(jsonInput)
    } catch {
      setStatusMsg({ kind: 'err', text: 'Invalid JSON — paste or upload a valid Angel OS Blueprint file.' })
      return
    }

    setApplying(true)
    try {
      const res = await fetch('/api/template-ops/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ blueprint: parsed, overwriteExisting }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setStatusMsg({ kind: 'err', text: json?.message || `Apply failed (HTTP ${res.status})` })
        return
      }
      setStatusMsg({
        kind: 'ok',
        text: `Blueprint applied: ${json.pagesCreated} created, ${json.pagesUpdated} updated, ${json.pagesSkipped} skipped.`,
      })
    } catch (err) {
      setStatusMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Network error' })
    } finally {
      setApplying(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Site Templates &amp; Portal Blueprints</h1>
        <p className="text-sm text-muted-foreground">
          Built on Article VI Suitcase portability — export any portal&apos;s page tree, blocks, and Spaces structure as a clean JSON blueprint, or stamp a blueprint onto this portal in one click.
        </p>
      </div>

      {statusMsg && (
        <div
          className={`rounded-lg border px-4 py-3 text-sm ${
            statusMsg.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-destructive/30 bg-destructive/10 text-destructive'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Export Card */}
      <div className="rounded-lg border border-border bg-card p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">1. Export Current Portal Blueprint</h2>
            <p className="text-xs text-muted-foreground">
              Captures all pages (including DNN parent-child hierarchy, navOrder, access levels, and layout blocks) + Spaces &amp; public channels. Zero secrets or PII exported.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={handleExport}
              className="rounded-md bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {exporting ? 'Exporting…' : '📦 Export Blueprint'}
            </button>
            {exported && (
              <button
                type="button"
                onClick={handleDownload}
                className="rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted"
              >
                ⬇ Download .json
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Import / Apply Card */}
      <div className="rounded-lg border border-border bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">2. Apply / Clone Blueprint into This Portal</h2>
            <p className="text-xs text-muted-foreground">
              Upload or paste an <code>angel-os-blueprint/v1</code> JSON file to stamp its pages and menu tree into this portal.
            </p>
          </div>
          <label className="cursor-pointer rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted">
            Upload .json
            <input type="file" accept=".json,application/json" onChange={handleFileUpload} className="hidden" />
          </label>
        </div>

        <textarea
          rows={10}
          value={jsonInput}
          onChange={(e) => setJsonInput(e.target.value)}
          placeholder='Paste an angel-os-blueprint/v1 JSON here (or click "Export Blueprint" above to inspect this portal)...'
          className="w-full rounded-md border border-border bg-background p-3 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={overwriteExisting}
              onChange={(e) => setOverwriteExisting(e.target.checked)}
              className="rounded border-border"
            />
            Overwrite existing pages that share the same slug (default: skip existing slugs safely)
          </label>

          <button
            type="button"
            disabled={applying || !jsonInput.trim()}
            onClick={handleApply}
            className="rounded-md bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            {applying ? 'Applying Blueprint…' : '🚀 Apply Blueprint'}
          </button>
        </div>
      </div>
    </div>
  )
}
