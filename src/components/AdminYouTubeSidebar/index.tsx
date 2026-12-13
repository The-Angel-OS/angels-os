'use client'

import React, { useState } from 'react'
import { useDocumentInfo, useFormFields } from '@payloadcms/ui'

type DigestPreset = 'trip_memoir' | 'history_dossier' | 'creator_doc'

function extractVideoId(url: string): string | null {
  if (!url) return null
  try {
    const u = new URL(url.trim())
    if (u.hostname.includes('youtu.be')) {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0]
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null
    }
    const v = u.searchParams.get('v')
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v
    const m = u.pathname.match(/\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})/)
    if (m) return m[1]
  } catch {
    // ignore
  }
  return null
}

export const AdminYouTubeSidebar: React.FC = () => {
  const { id } = useDocumentInfo()
  const sourceUrl = useFormFields(([fields]) => String(fields?.sourceUrl?.value || ''))
  const tenantVal = useFormFields(([fields]) => {
    const v = fields?.tenant?.value
    if (typeof v === 'object' && v && 'id' in v) return Number((v as { id: unknown }).id)
    return Number(v || 0)
  })

  const videoId = extractVideoId(sourceUrl)
  const [preset, setPreset] = useState<DigestPreset>('trip_memoir')
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  if (!id || !videoId) {
    return (
      <div
        style={{
          padding: '12px',
          borderRadius: '8px',
          border: '1px solid var(--theme-elevation-150)',
          marginBottom: '16px',
          fontSize: '12px',
          color: 'var(--theme-elevation-600)',
        }}
      >
        <strong>YouTube Studio Cockpit</strong>
        <div style={{ marginTop: '4px' }}>
          Save a post with a YouTube <code>sourceUrl</code> to enable Transcript, Digest, 20-Lang
          SEO &amp; Thumbnail controls.
        </div>
      </div>
    )
  }

  const callAction = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(action)
    setMsg(null)
    try {
      const res = await fetch('/api/youtube/thumbnails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action,
          postId: id,
          videoId,
          ...(tenantVal > 0 ? { tenantId: tenantVal } : {}),
          ...extra,
        }),
      })
      const json = (await res.json()) as Record<string, unknown>
      if (!res.ok || !json.ok) {
        setMsg({
          ok: false,
          text: String(json.reason || json.error || `Failed (HTTP ${res.status})`),
        })
        return
      }
      if (action === 'pull_transcript') {
        setMsg({ ok: true, text: `Transcript ready (${json.wordCount || '?'} words). Refresh to view.` })
      } else if (action === 'update_description') {
        setMsg({ ok: true, text: `Chapters (${json.chaptersCount || 0}) & description updated.` })
      } else if (action === 'run_digest') {
        setMsg({ ok: true, text: `Digest (${json.preset}) generated (${json.chars || 0} chars).` })
      } else if (action === 'push_description') {
        setMsg({
          ok: true,
          text: json.skipped ? `Skipped (${json.reason})` : 'Description pushed to YouTube!',
        })
      } else if (action === 'localize_one') {
        const count = Array.isArray(json.languagesTranslated) ? json.languagesTranslated.length : 20
        setMsg({ ok: true, text: `Synced ${count} auto-dub languages to YouTube!` })
      } else if (action === 'apply_one') {
        setMsg({
          ok: true,
          text: `Thumbnail pushed to YouTube & synced to meta.image (${Math.round(Number(json.bytes || 0) / 1024)} KB)!`,
        })
      } else if (action === 'sync_channel') {
        const created = Number(json.created || 0)
        const skipped = Number(json.skipped || 0)
        setMsg({
          ok: true,
          text: `Sync complete: ${created} new video${created === 1 ? '' : 's'}, ${skipped} existing.`,
        })
      } else {
        setMsg({ ok: true, text: `${action} succeeded!` })
      }
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : 'Network error.' })
    } finally {
      setBusy(null)
    }
  }

  const btnStyle: React.CSSProperties = {
    width: '100%',
    padding: '7px 10px',
    borderRadius: '6px',
    border: '1px solid var(--theme-elevation-200)',
    background: 'var(--theme-elevation-100)',
    color: 'var(--theme-text)',
    fontSize: '12px',
    fontWeight: 600,
    cursor: busy ? 'not-allowed' : 'pointer',
    textAlign: 'left',
  }

  return (
    <div
      style={{
        padding: '12px',
        borderRadius: '8px',
        border: '1px solid var(--theme-elevation-200)',
        background: 'var(--theme-elevation-50)',
        marginBottom: '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: '13px' }}>YouTube Studio Cockpit</strong>
        <code style={{ fontSize: '11px', opacity: 0.7 }}>{videoId}</code>
      </div>

      <button
        type="button"
        disabled={busy !== null}
        style={{
          ...btnStyle,
          background: 'rgba(16,185,129,0.14)',
          borderColor: 'rgba(16,185,129,0.4)',
          color: '#10b981',
        }}
        onClick={() => void callAction('sync_channel')}
      >
        {busy === 'sync_channel' ? '↻ Syncing Channel…' : '↻ Run Channel Sync Now'}
      </button>

      <button
        type="button"
        disabled={busy !== null}
        style={btnStyle}
        onClick={() => void callAction('pull_transcript', { force: false })}
      >
        {busy === 'pull_transcript' ? '1. Pulling Transcript…' : '1. Pull Transcript'}
      </button>

      <button
        type="button"
        disabled={busy !== null}
        style={btnStyle}
        onClick={() => void callAction('update_description')}
      >
        {busy === 'update_description' ? '2. Updating Chapters…' : '2. Update Description & Chapters'}
      </button>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
        <select
          value={preset}
          onChange={(e) => setPreset(e.target.value as DigestPreset)}
          disabled={busy !== null}
          style={{
            width: '100%',
            padding: '5px 8px',
            borderRadius: '6px',
            border: '1px solid var(--theme-elevation-200)',
            background: 'var(--theme-input-bg)',
            color: 'var(--theme-text)',
            fontSize: '11px',
          }}
        >
          <option value="trip_memoir">Trip Memoir / Ride-Along</option>
          <option value="history_dossier">Deep Analysis / Research</option>
          <option value="creator_doc">Standard Creator Digest</option>
        </select>
        <button
          type="button"
          disabled={busy !== null}
          style={btnStyle}
          onClick={() => void callAction('run_digest', { preset })}
        >
          {busy === 'run_digest' ? '3. Building Digest…' : '3. Run Digest Builder'}
        </button>
      </div>

      <button
        type="button"
        disabled={busy !== null}
        style={btnStyle}
        onClick={() => void callAction('push_description', { force: false })}
      >
        {busy === 'push_description' ? '4a. Pushing Description…' : '4a. Push Description to YouTube'}
      </button>

      <button
        type="button"
        disabled={busy !== null}
        style={btnStyle}
        onClick={() =>
          void callAction('localize_one', { requireAutoDub: false, syncDescription: true, force: true })
        }
      >
        {busy === 'localize_one' ? '4b. Translating 20 Langs…' : '4b. Push 20-Lang Auto-Dub SEO'}
      </button>

      <button
        type="button"
        disabled={busy !== null}
        style={{
          ...btnStyle,
          background: '#f59e0b',
          color: '#0f172a',
          borderColor: '#d97706',
        }}
        onClick={() => void callAction('apply_one', { force: true })}
      >
        {busy === 'apply_one' ? '5. Pushing Thumbnail…' : '5. Push Thumbnail + Sync meta.image'}
      </button>

      {msg && (
        <div
          style={{
            padding: '6px 8px',
            borderRadius: '6px',
            fontSize: '11px',
            background: msg.ok ? 'rgba(16,185,129,0.15)' : 'rgba(239,68,68,0.15)',
            color: msg.ok ? '#10b981' : '#ef4444',
          }}
        >
          {msg.text}
        </div>
      )}
    </div>
  )
}
