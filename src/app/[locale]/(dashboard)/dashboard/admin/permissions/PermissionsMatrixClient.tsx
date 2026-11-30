'use client'

import React, { useCallback, useEffect, useState } from 'react'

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

const CELL_STYLE: Record<CellState, { symbol: string; title: string; cls: string }> = {
  inherit: {
    symbol: '·',
    title: 'Inherit default role policy (click to Allow)',
    cls: 'border-border bg-background text-muted-foreground hover:border-primary/50',
  },
  allow: {
    symbol: '✓',
    title: 'Explicit Allow (click to Deny)',
    cls: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold',
  },
  deny: {
    symbol: '✕',
    title: 'Explicit Deny — overrides all grants (click to Inherit)',
    cls: 'border-destructive/40 bg-destructive/15 text-destructive font-bold',
  },
}

export function PermissionsMatrixClient() {
  const [entityTab, setEntityTab] = useState<EntityTab>('page')
  const [roles, setRoles] = useState<MatrixRole[]>([])
  const [permissions, setPermissions] = useState<string[]>(['View', 'Edit', 'Manage'])
  const [entities, setEntities] = useState<MatrixEntity[]>([])
  const [cells, setCells] = useState<Record<string, CellState>>({})
  const [selectedEntityId, setSelectedEntityId] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  const loadMatrix = useCallback(async (tab: EntityTab) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/permissions-ops/matrix?entityName=${tab}`)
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

  const activeEntity = entities.find((e) => e.id === selectedEntityId) || entities[0] || null

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Role × Permission Matrix</h1>
          <p className="text-sm text-muted-foreground">
            Oqtane-style access control over <code>PermissionService</code> — click any cell to cycle{' '}
            <strong>Inherit (·)</strong> → <strong className="text-emerald-600 dark:text-emerald-400">Allow (✓)</strong> →{' '}
            <strong className="text-destructive">Deny (✕)</strong>. Explicit Deny always wins.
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

      {loading ? (
        <div className="rounded-lg border border-border bg-card p-10 text-center text-sm text-muted-foreground">
          Loading permission matrix…
        </div>
      ) : entities.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/10 p-10 text-center text-sm text-muted-foreground">
          No {entityTab}s found in this portal yet.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
          {/* Entity Picker Rail */}
          <div className="rounded-lg border border-border bg-card p-2 space-y-1 max-h-[520px] overflow-y-auto">
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Select {entityTab}
            </div>
            {entities.map((ent) => {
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
              <div className="border-b border-border px-4 py-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold">{activeEntity.label}</h2>
                  {activeEntity.subtitle && (
                    <p className="font-mono text-[11px] text-muted-foreground">{activeEntity.subtitle}</p>
                  )}
                </div>
                <span className="rounded bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {entityTab}:{activeEntity.id}
                </span>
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
                        const meta = CELL_STYLE[state]
                        const isBusy = savingKey === key
                        return (
                          <td key={perm} className="px-4 py-3 text-center">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleCycleCell(activeEntity.id, role.key, perm)}
                              title={meta.title}
                              className={`inline-flex h-8 w-16 items-center justify-center rounded-md border text-xs transition-all disabled:opacity-50 ${meta.cls}`}
                            >
                              {isBusy ? '…' : meta.symbol}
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
