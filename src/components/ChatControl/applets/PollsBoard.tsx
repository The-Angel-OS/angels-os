'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import { BarChart2, Plus, Trash2, Lock, Unlock, Loader2, CheckCircle2 } from 'lucide-react'
import { useAuth } from '@/providers/Auth'

const SERVER_URL = ''

export interface PollOption {
  id: string
  label: string
  votes: string[]
}

export interface ChannelPoll {
  id: string
  question: string
  options: PollOption[]
  allowMultiple?: boolean
  closed?: boolean
  createdBy?: string
  createdAt: string
}

interface PollsBoardProps {
  channelId?: string | number
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
}

export function togglePollVote(
  poll: ChannelPoll,
  optionId: string,
  userId: string,
): ChannelPoll {
  if (poll.closed) return poll
  const uid = String(userId)
  return {
    ...poll,
    options: poll.options.map((opt) => {
      const hasVoted = opt.votes.includes(uid)
      if (opt.id === optionId) {
        return {
          ...opt,
          votes: hasVoted ? opt.votes.filter((v) => v !== uid) : [...opt.votes, uid],
        }
      }
      if (!poll.allowMultiple && hasVoted) {
        return { ...opt, votes: opt.votes.filter((v) => v !== uid) }
      }
      return opt
    }),
  }
}

/**
 * Spaces Punchlist #20.2 — Live Channel Polls Applet (`Channels.data.polls`).
 * Persists via PATCH /api/channels/<id> without clobbering sibling surface data.
 * Zero DB migrations.
 */
export function PollsBoard({ channelId }: PollsBoardProps) {
  const { user } = useAuth()
  const viewerId = user?.id != null ? String(user.id) : null

  const [polls, setPolls] = useState<ChannelPoll[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [question, setQuestion] = useState('')
  const [optionDrafts, setOptionDrafts] = useState<string[]>(['', ''])
  const [allowMultiple, setAllowMultiple] = useState(false)
  const channelDataRef = useRef<Record<string, unknown>>({})

  const loadPolls = useCallback(async () => {
    if (!channelId) {
      setPolls([])
      setLoading(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`${SERVER_URL}/api/channels/${channelId}?depth=0`, {
        credentials: 'include',
      })
      if (!res.ok) throw new Error(`Failed to load polls (${res.status})`)
      const doc = await res.json()
      const dataObj =
        doc?.data && typeof doc.data === 'object' ? (doc.data as Record<string, unknown>) : {}
      channelDataRef.current = dataObj
      setPolls(Array.isArray(dataObj.polls) ? (dataObj.polls as ChannelPoll[]) : [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load polls')
    } finally {
      setLoading(false)
    }
  }, [channelId])

  useEffect(() => {
    void loadPolls()
  }, [loadPolls])

  const persistPolls = useCallback(
    async (nextPolls: ChannelPoll[]) => {
      if (!channelId) return
      const snapshot = polls
      setPolls(nextPolls)
      setSaving(true)
      setError(null)
      try {
        const nextData = { ...channelDataRef.current, polls: nextPolls }
        const res = await fetch(`${SERVER_URL}/api/channels/${channelId}`, {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ data: nextData }),
        })
        if (!res.ok) throw new Error(`Save failed (${res.status})`)
        channelDataRef.current = nextData
      } catch (err) {
        setPolls(snapshot)
        setError(err instanceof Error ? err.message : 'Failed to save poll')
      } finally {
        setSaving(false)
      }
    },
    [channelId, polls],
  )

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault()
    const cleanQ = question.trim()
    const cleanOpts = optionDrafts.map((o) => o.trim()).filter(Boolean)
    if (!cleanQ || cleanOpts.length < 2) return

    const newPoll: ChannelPoll = {
      id: makeId('poll'),
      question: cleanQ,
      options: cleanOpts.map((label) => ({ id: makeId('opt'), label, votes: [] })),
      allowMultiple,
      closed: false,
      createdBy: viewerId || undefined,
      createdAt: new Date().toISOString(),
    }
    setQuestion('')
    setOptionDrafts(['', ''])
    setAllowMultiple(false)
    setShowCreate(false)
    await persistPolls([newPoll, ...polls])
  }

  const handleVote = (pollId: string, optionId: string) => {
    if (!viewerId) return
    const next = polls.map((p) => (p.id === pollId ? togglePollVote(p, optionId, viewerId) : p))
    void persistPolls(next)
  }

  const handleToggleClosed = (pollId: string) => {
    const next = polls.map((p) => (p.id === pollId ? { ...p, closed: !p.closed } : p))
    void persistPolls(next)
  }

  const handleDelete = (pollId: string) => {
    const next = polls.filter((p) => p.id !== pollId)
    void persistPolls(next)
  }

  if (loading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-muted-foreground">
        <Loader2 size={20} className="animate-spin mr-2" />
        <span className="text-xs">Loading polls…</span>
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-y-auto p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart2 size={16} className="text-primary" />
          <h3 className="text-sm font-semibold text-foreground">
            Channel Polls <span className="text-muted-foreground">({polls.length})</span>
          </h3>
          {saving && <span className="text-[11px] text-primary animate-pulse">Saving…</span>}
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
        >
          <Plus size={14} />
          New Poll
        </button>
      </div>

      {error && (
        <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          {error}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreatePoll}
          className="rounded-xl border border-border bg-card p-4 space-y-3"
        >
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">
              Poll Question
            </label>
            <input
              type="text"
              required
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="What should we cover in next week's livestream?"
              className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-muted-foreground">
              Options (2–6)
            </label>
            {optionDrafts.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  required={idx < 2}
                  value={opt}
                  onChange={(e) => {
                    const next = [...optionDrafts]
                    next[idx] = e.target.value
                    setOptionDrafts(next)
                  }}
                  placeholder={`Option ${idx + 1}`}
                  className="h-8 flex-1 rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                />
                {optionDrafts.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setOptionDrafts(optionDrafts.filter((_, i) => i !== idx))}
                    className="rounded p-1 text-muted-foreground hover:text-destructive"
                    title="Remove option"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
            {optionDrafts.length < 6 && (
              <button
                type="button"
                onClick={() => setOptionDrafts([...optionDrafts, ''])}
                className="text-xs font-medium text-primary hover:underline"
              >
                + Add another option
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={allowMultiple}
                onChange={(e) => setAllowMultiple(e.target.checked)}
                className="rounded border-border"
              />
              Allow multiple choices
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-md border border-border px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                Post Poll
              </button>
            </div>
          </div>
        </form>
      )}

      {polls.length === 0 && !showCreate ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/10 p-10 text-center">
          <BarChart2 size={30} className="mb-3 text-muted-foreground/40" />
          <h4 className="text-sm font-semibold">No polls in this channel yet</h4>
          <p className="mt-1 max-w-xs text-xs text-muted-foreground">
            Create a quick poll to let your community vote on topics, events, or merchandise drops.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {polls.map((poll) => {
            const totalVotes = poll.options.reduce((sum, o) => sum + o.votes.length, 0)
            return (
              <div
                key={poll.id}
                className="rounded-xl border border-border bg-card p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold text-foreground">{poll.question}</h4>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {totalVotes} vote{totalVotes !== 1 ? 's' : ''}
                      {poll.allowMultiple ? ' · Multi-select' : ' · Single choice'}
                      {poll.closed ? ' · Closed' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleToggleClosed(poll.id)}
                      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      title={poll.closed ? 'Reopen poll' : 'Close poll'}
                    >
                      {poll.closed ? <Unlock size={13} /> : <Lock size={13} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(poll.id)}
                      className="rounded p-1 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      title="Delete poll"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {poll.options.map((opt) => {
                    const pct = totalVotes > 0 ? Math.round((opt.votes.length / totalVotes) * 100) : 0
                    const voted = Boolean(viewerId && opt.votes.includes(viewerId))
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={Boolean(poll.closed) || !viewerId}
                        onClick={() => handleVote(poll.id, opt.id)}
                        className={`relative w-full overflow-hidden rounded-lg border px-3 py-2 text-left text-xs transition-colors disabled:cursor-default ${
                          voted
                            ? 'border-primary/60 bg-primary/10 text-foreground'
                            : 'border-border bg-background hover:border-primary/40 text-foreground'
                        }`}
                      >
                        <div
                          className={`pointer-events-none absolute inset-y-0 left-0 transition-all duration-300 ${
                            voted ? 'bg-primary/20' : 'bg-muted/60'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                        <div className="relative flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-medium">
                            {voted && <CheckCircle2 size={13} className="text-primary shrink-0" />}
                            {opt.label}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                            {pct}% ({opt.votes.length})
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
