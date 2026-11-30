'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'

type EntityTab = 'page' | 'space' | 'applet'
type CellState = 'inherit' | 'allow' | 'deny'

interface MatrixRole {
  key: string
  label: string
}

interface MatrixEntity {
  id: string
  label: string
  subtitle?: string
}

const NEXT_STATE: Record<CellState, CellState> = {
  inherit: 'allow',
  allow: 'deny',
  deny: 'inherit',
}

function getCellDisplay(state: CellState, defaultAllowed: boolean) {
  if (state === 'allow') {
    return {
      label: '✓ Allow',
      title: 'Explicit Allow override (click to Deny)',
      cls: 'border-emerald-500/50 bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 font-semibold',
    }
  }
  if (state === 'deny') {
    return {
      label: '✕ Deny',
      title: 'Explicit Deny — overrides all grants (click to Inherit default)',
      cls: 'border-destructive/50 bg-destructive/20 text-destructive font-semibold',
    }
  }
  if (defaultAllowed) {
    return {
      label: '✓ auto',
      title: 'Allowed by current portal/role defaults (click to pin explicit Allow)',
      cls: 'border-emerald-500/25 bg-emerald-500/5 text-emerald-600/80 dark:text-emerald-400/80 hover:border-emerald-500/50',
    }
  }
  return {
    label: '— auto',
    title: 'Not granted by current defaults (click to grant explicit Allow)',
    cls: 'border-border bg-muted/20 text-muted-foreground/70 hover:border-primary/50',
  }
}

export function PermissionsMatrixClient() {
  const [entityTab, setEntityTab] = useState<EntityTab>('page')
  const [roles, setRoles] = useState<MatrixRole[]>([])
  const [permissions, setPermissions] = useState<string[]>(['View', 'Edit', 'Manage'])
  const [entities, setEntities] = useState<MatrixEntity[]>([])
  const [cells, setCells] = useState<Record<string, CellState>>({})
  const [defaults, setDefaults] = useState<Record<string, boolean>>({})
  const [selectedEntityId, setSelectedEntityId] = useState<string>('')
  const [entitySearch, setEntitySearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const [backfilling, setBackfilling] = useState(false)
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const loadMatrix = useCallback(async (tab: EntityTab) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/permissions-ops/matrix?entityName=${tab}`, {
        credentials: 'include',
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setToast({ kind: 'err', text: json?.message || `Failed to load matrix (HTTP ${res.status})` })
        return
      }
      setRoles(json.roles || [])
      setPermissions(json.permissions || ['View', 'Edit', 'Manage'])
      const list: MatrixEntity[] = json.entities || []
      setEntities(list)
      setCells(json.cells || {})
      setDefaults(json.defaults || {})
      setSelectedEntityId(list[0]?.id || '')
    } catch (err) {
      setToast({ kind: 'err', text: err instanceof Error ? err.message : 'Network error' })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadMatrix(entityTab)
  }, [entityTab, loadMatrix])

  const handleCycleCell = async (entityId: string, roleKey: string, perm: string) => {
    const key = `${entityId}::${roleKey}::${perm}`
    const current: CellState = cells[key] || 'inherit'
    const next = NEXT_STATE[current]

    setCells((prev) => ({ ...prev, [key]: next }))
    setSavingKey(key)
    try {
      const res = await fetch('/api/permissions-ops/set', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityName: entityTab,
          entityId,
          roleName: roleKey,
          permissionName: perm,
          state: next,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        setCells((prev) => ({ ...prev, [key]: current }))
        setToast({ kind: 'err', text: json?.message || `Save failed (HTTP ${res.status})` })
      } else {
        setToast({ kind: 'ok', text: `${roleKey} · ${perm} → ${next.toUpperCase()}` })
      }
    } catch (err) {
      setCells((prev) => ({ ...prev, [key]: current }))
      setToast({ kind: 'err', text: err instanceof Error ? err.message : 'Network error' })
    } finally {
      setSavingKey(null)
    }
  }

  const handlePinDefaults = async (entityId: string) => {
    setBackfilling(true)
    setToast(null)
    let savedCount = 0
    try {
      for (const role of roles) {
        for (const perm of permissions) {
          const key = `${entityId}::${role.key}::${perm}`
          if (cells[key] && cells[key] !== 'inherit') continue
          const desired: CellState = defaults[key] ? 'allow' : 'deny'
          const res = await fetch('/api/permissions-ops/set', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              entityName: entityTab,
              entityId,
              roleName: role.key,
              permissionName: perm,
              state: desired,
            }),
          })
          if (res.ok) {
            savedCount++
            setCells((prev) => ({ ...prev, [key]: desired }))
          }
        }
      }
      setToast({
        kind: 'ok',
        text: `Materialized ${savedCount} explicit permission rule${savedCount !== 1 ? 's' : ''} from current defaults.`,
      })
    } catch (err) {
      setToast({ kind: 'err', text: err instanceof Error ? err.message : 'Backfill failed' })
    } finally {
      setBackfilling(false)
    }
  }

  const filteredEntities = useMemo(() => {
    const q = entitySearch.trim().toLowerCase()
    if (!q) return entities
    return entities.filter(
      (e) =>
        e.label.toLowerCase().includes(q) ||
        (e.subtitle || '').toLowerCase().includes(q),
    )
  }, [entities, entitySearch])

  const activeEntity =
    filteredEntities.find((e) => e.id === selectedEntityId) || filteredEntities[0] || null

  const overrideCountForActive = useMemo(() => {
    if (!activeEntity) return 0
    const prefix = `${activeEntity.id}::`
    return Object.entries(cells).filter(([k, v]) => k.startsWith(prefix) && v !== 'inherit').length
  }, [activeEntity, cells])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Role × Permission Matrix</h1>
          <p className="text-sm text-muted-foreground">
            Live effective permissions over <code>PermissionService</code> — cells show current defaults (
            <strong className="text-emerald-600 dark:text-emerald-400">✓ auto</strong> /{' '}
            <strong>— auto</strong>). Click any cell to override:{' '}
            <strong className="text-emerald-600 dark:text-emerald-400">✓ Allow</strong> →{' '}
            <strong className="text-destructive">✕ Deny</strong> → <strong>auto</strong>.
          </p>
        </div>
        {toast && (
          <span
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              toast.kind === 'ok'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'border-destructive/30 bg-destructive/10 text-destructive'
            }`}
          >
            {toast.text}
          </span>
        )}
      </div>

      {/* Entity Type Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { key: 'page', label: '📄 Pages' },
              { key: 'space', label: '💬 Spaces' },
              { key: 'applet', label: '🧩 Applets' },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setEntityTab(t.key)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
                entityTab === t.key
                  ? 'bg-primary text-primary-foreground'
                  : 'border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <input
          type="search"
          value={entitySearch}
          onChange={(e) => setEntitySearch(e.target.value)}
          placeholder={`Filter ${entityTab}s…`}
          className="h-8 w-52 rounded-md border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
        />
      </div>

      {loading ? (
        <div className="rounded-lg border border-border bg-card p-10 text-center text-sm text-muted-foreground">
          Loading permission matrix…
        </div>
      ) : filteredEntities.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/10 p-10 text-center text-sm text-muted-foreground">
          No {entityTab}s match this filter.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
          {/* Entity Picker Rail */}
          <div className="rounded-lg border border-border bg-card p-2 space-y-1 max-h-[540px] overflow-y-auto">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Select {entityTab} ({filteredEntities.length})
            </div>
            {filteredEntities.map((ent) => {
              const isSelected = activeEntity?.id === ent.id
              return (
                <button
                  key={ent.id}
                  type="button"
                  onClick={() => setSelectedEntityId(ent.id)}
                  className={`flex w-full flex-col items-start rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                    isSelected
                      ? 'bg-primary text-primary-foreground'
                      : 'hover:bg-muted text-foreground'
                  }`}
                >
                  <span className="font-medium truncate w-full">{ent.label}</span>
                  {ent.subtitle && (
                    <span
                      className={`font-mono text-[10px] truncate w-full ${
                        isSelected ? 'text-primary-foreground/80' : 'text-muted-foreground'
                      }`}
                    >
                      {ent.subtitle}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          {/* Role × Permission Grid */}
          {activeEntity && (
            <div className="rounded-lg border border-border bg-card overflow-x-auto">
              <div className="border-b border-border px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">{activeEntity.label}</h2>
                  {activeEntity.subtitle && (
                    <p className="font-mono text-[11px] text-muted-foreground">{activeEntity.subtitle}</p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                    {overrideCountForActive} explicit override{overrideCountForActive !== 1 ? 's' : ''}
                  </span>
                  <button
                    type="button"
                    disabled={backfilling}
                    onClick={() => void handlePinDefaults(activeEntity.id)}
                    className="rounded-md border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted disabled:opacity-50"
                    title="Persist current effective defaults as explicit rows in the Permissions collection"
                  >
                    {backfilling ? 'Saving…' : 'Pin Defaults'}
                  </button>
                </div>
              </div>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/30">
                    <th className="px-4 py-2.5 font-semibold text-muted-foreground">Role</th>
                    {permissions.map((perm) => (
                      <th key={perm} className="px-4 py-2.5 text-center font-semibold text-muted-foreground">
                        {perm}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {roles.map((role) => (
                    <tr key={role.key} className="hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <div className="font-medium text-foreground">{role.label}</div>
                        <div className="font-mono text-[10px] text-muted-foreground">{role.key}</div>
                      </td>
                      {permissions.map((perm) => {
                        const key = `${activeEntity.id}::${role.key}::${perm}`
                        const state: CellState = cells[key] || 'inherit'
                        const defaultAllowed = Boolean(defaults[key])
                        const meta = getCellDisplay(state, defaultAllowed)
                        const isBusy = savingKey === key
                        return (
                          <td key={perm} className="px-4 py-3 text-center">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleCycleCell(activeEntity.id, role.key, perm)}
                              title={meta.title}
                              className={`inline-flex h-8 w-20 items-center justify-center rounded-md border text-[11px] transition-all disabled:opacity-50 ${meta.cls}`}
                            >
                              {isBusy ? '…' : meta.label}
                            </button>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
