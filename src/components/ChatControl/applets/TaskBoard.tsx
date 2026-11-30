'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { CheckSquare, Plus, Trash2, ArrowRight, ArrowLeft, Loader2 } from 'lucide-react'

// Same-origin relative URL so subdomain session cookies always ride along
const SERVER_URL = ''

export type TaskStatus = 'todo' | 'in_progress' | 'done'
export type TaskPriority = 'low' | 'medium' | 'high'

export interface ChannelTask {
  id: string
  title: string
  status: TaskStatus
  priority: TaskPriority
  createdAt: string
}

interface TaskBoardProps {
  channelId?: string | number
  spaceId?: string | null
}

const COLUMNS: { id: TaskStatus; label: string; accent: string }[] = [
  { id: 'todo', label: 'To Do', accent: 'border-slate-500/30 bg-slate-500/5' },
  { id: 'in_progress', label: 'In Progress', accent: 'border-amber-500/30 bg-amber-500/5' },
  { id: 'done', label: 'Done', accent: 'border-emerald-500/30 bg-emerald-500/5' },
]

function makeTaskId(): string {
  return 't_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7)
}

/**
 * Live 3-Column Kanban Task Board Surface for any Angel OS Channel.
 * Persists cleanly into `Channels.data.tasks` via PATCH without clobbering
 * sibling surface data (e.g. `Channels.data.notes`). Zero DB migrations.
 */
export function TaskBoard({ channelId }: TaskBoardProps) {
  const [tasks, setTasks] = useState<ChannelTask[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [newPriority, setNewPriority] = useState<TaskPriority>('medium')

  const dataRef = useRef<Record<string, unknown>>({})

  useEffect(() => {
    if (!channelId) {
      setTasks([])
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    fetch(`${SERVER_URL}/api/channels/${channelId}?depth=0`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((doc) => {
        if (cancelled) return
        const data = (doc?.data && typeof doc.data === 'object' ? doc.data : {}) as Record<string, unknown>
        dataRef.current = data
        const list = Array.isArray(data.tasks) ? (data.tasks as ChannelTask[]) : []
        setTasks(list)
      })
      .catch(() => {
        if (!cancelled) setError('Could not load channel tasks.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [channelId])

  const persistTasks = useCallback(
    async (nextTasks: ChannelTask[]) => {
      if (!channelId) return
      setSaving(true)
      setError(null)
      try {
        const nextData = { ...dataRef.current, tasks: nextTasks }
        dataRef.current = nextData
        const res = await fetch(`${SERVER_URL}/api/channels/${channelId}`, {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: nextData }),
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
      } catch {
        setError('Could not save task changes.')
      } finally {
        setSaving(false)
      }
    },
    [channelId],
  )

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault()
    const title = newTitle.trim()
    if (!title) return
    const next: ChannelTask[] = [
      {
        id: makeTaskId(),
        title,
        status: 'todo',
        priority: newPriority,
        createdAt: new Date().toISOString(),
      },
      ...tasks,
    ]
    setTasks(next)
    setNewTitle('')
    void persistTasks(next)
  }

  const moveTask = (id: string, dir: -1 | 1) => {
    const order: TaskStatus[] = ['todo', 'in_progress', 'done']
    const next = tasks.map((t) => {
      if (t.id !== id) return t
      const idx = order.indexOf(t.status)
      const nextIdx = Math.max(0, Math.min(order.length - 1, idx + dir))
      return { ...t, status: order[nextIdx] }
    })
    setTasks(next)
    void persistTasks(next)
  }

  const deleteTask = (id: string) => {
    const next = tasks.filter((t) => t.id !== id)
    setTasks(next)
    void persistTasks(next)
  }

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-xs text-muted-foreground gap-2">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading channel tasks...
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Header & Quick Add Bar */}
      <div className="shrink-0 border-b border-border px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div className="flex items-center gap-2 shrink-0">
          <CheckSquare className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold text-foreground">Channel Tasks</span>
          <span className="text-[11px] text-muted-foreground">({tasks.length})</span>
          {saving && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
        </div>

        <form onSubmit={handleAddTask} className="flex flex-1 items-center gap-2">
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Add a task to this channel..."
            className="flex-1 min-w-0 rounded-md border border-border bg-muted/30 px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <select
            value={newPriority}
            onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
            aria-label="Priority"
            className="rounded-md border border-border bg-background px-2 py-1.5 text-xs text-foreground"
          >
            <option value="low">Low</option>
            <option value="medium">Med</option>
            <option value="high">High</option>
          </select>
          <button
            type="submit"
            disabled={!newTitle.trim() || !channelId}
            className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        </form>
      </div>

      {error && (
        <div className="shrink-0 bg-destructive/10 px-4 py-1.5 text-xs text-destructive">
          {error}
        </div>
      )}

      {/* 3-Column Kanban Grid */}
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 h-full">
          {COLUMNS.map((col) => {
            const colTasks = tasks.filter((t) => t.status === col.id)
            return (
              <div
                key={col.id}
                className={`flex flex-col rounded-xl border p-3 min-h-[220px] ${col.accent}`}
              >
                <div className="flex items-center justify-between mb-3 px-1">
                  <span className="text-xs font-bold uppercase tracking-wider text-foreground">
                    {col.label}
                  </span>
                  <span className="rounded-full bg-background/80 px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                    {colTasks.length}
                  </span>
                </div>

                <div className="space-y-2 flex-1">
                  {colTasks.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-border/60 p-4 text-center text-[11px] text-muted-foreground">
                      No tasks here
                    </div>
                  ) : (
                    colTasks.map((task) => (
                      <div
                        key={task.id}
                        className="rounded-lg border border-border bg-card p-3 shadow-xs space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p
                            className={`text-xs font-medium leading-snug ${
                              task.status === 'done' ? 'line-through text-muted-foreground' : 'text-foreground'
                            }`}
                          >
                            {task.title}
                          </p>
                          <span
                            className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                              task.priority === 'high'
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                : task.priority === 'medium'
                                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                  : 'bg-slate-500/15 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {task.priority}
                          </span>
                        </div>
                        <div className="flex items-center justify-between pt-1 border-t border-border/50">
                          <div className="flex items-center gap-1">
                            {col.id !== 'todo' && (
                              <button
                                type="button"
                                onClick={() => moveTask(task.id, -1)}
                                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                                title="Move left"
                              >
                                <ArrowLeft className="h-3 w-3" />
                              </button>
                            )}
                            {col.id !== 'done' && (
                              <button
                                type="button"
                                onClick={() => moveTask(task.id, 1)}
                                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                                title="Move right"
                              >
                                <ArrowRight className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => deleteTask(task.id)}
                            className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            title="Delete task"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
