'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import {
  Hash,
  Lock,
  Pin,
  Sparkles,
  Users,
  MessageSquare,
  Send,
  Loader2,
  ArrowRight,
  LogIn,
  ShieldCheck,
} from 'lucide-react'
import { extractYouTubeVideoIds } from '@/utilities/spacesMoat'

export interface PublicPreviewChannel {
  id: string
  name: string
  description: string
  type: string
  isPublicPreview: boolean
}

export interface PublicPreviewMessage {
  id: string
  channel: string
  authorName: string
  isLeo: boolean
  isPinned: boolean
  text: string
  createdAt: string
}

export interface PublicSpacesPreviewProps {
  portalName: string
  spaceName: string
  spaceDescription: string
  memberCount: number
  channels: PublicPreviewChannel[]
  messagesByChannel: Record<string, PublicPreviewMessage[]>
  hasMemberships?: boolean
}

function formatRelativeTime(iso: string): string {
  try {
    const date = new Date(iso)
    const diffMs = Date.now() - date.getTime()
    const mins = Math.floor(diffMs / 60_000)
    if (mins < 1) return 'just now'
    if (mins < 60) return `${mins}m ago`
    const hrs = Math.floor(mins / 60)
    if (hrs < 24) return `${hrs}h ago`
    const days = Math.floor(hrs / 24)
    if (days < 30) return `${days}d ago`
    return date.toLocaleDateString()
  } catch {
    return ''
  }
}

export const PublicSpacesPreview: React.FC<PublicSpacesPreviewProps> = ({
  portalName,
  spaceName,
  spaceDescription,
  memberCount,
  channels,
  messagesByChannel,
  hasMemberships = false,
}) => {
  const defaultChannel =
    channels.find((c) => c.isPublicPreview && c.name === 'welcome')?.name ||
    channels.find((c) => c.isPublicPreview && c.name === 'announcements')?.name ||
    channels.find((c) => c.isPublicPreview)?.name ||
    channels[0]?.name ||
    'welcome'

  const [activeChannelName, setActiveChannelName] = useState<string>(defaultChannel)
  const [leoQuestion, setLeoQuestion] = useState('')
  const [leoReply, setLeoReply] = useState<string | null>(null)
  const [isAskingLeo, setIsAskingLeo] = useState(false)
  const [leoError, setLeoError] = useState<string | null>(null)

  const activeChannel = channels.find((c) => c.name === activeChannelName) || channels[0]
  const activeMessages = activeChannel?.isPublicPreview
    ? messagesByChannel[activeChannel.name] || []
    : []

  const handleAskLeo = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = leoQuestion.trim()
    if (!trimmed || isAskingLeo) return
    setIsAskingLeo(true)
    setLeoError(null)
    try {
      const res = await fetch('/api/leo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmed,
          channelSlug: activeChannelName,
        }),
      })
      const data = await res.json().catch(() => ({}))
      const text =
        data?.text || data?.reply || data?.message || data?.response || null
      if (!res.ok || !text) {
        setLeoError('Sign in to chat live with LEO across the full archive.')
      } else {
        setLeoReply(String(text))
      }
    } catch {
      setLeoError('Could not reach LEO right now — sign in to open full Spaces.')
    } finally {
      setIsAskingLeo(false)
    }
  }

  return (
    <div className="container py-8 sm:py-12 max-w-6xl">
      {/* Top Community Header Banner */}
      <div className="rounded-2xl border border-border bg-card/80 backdrop-blur p-6 sm:p-8 mb-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-5">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-primary/10 text-primary border border-primary/20 text-xs font-semibold uppercase tracking-wider">
              <MessageSquare className="w-3.5 h-3.5" />
              Community Space Preview
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
              {portalName} — {spaceName}
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground max-w-2xl">
              {spaceDescription ||
                'Explore open channels, pinned welcome guides, and real conversations. Join free to reply, unlock member rooms, and chat with LEO.'}
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <Users className="w-3.5 h-3.5 text-primary" />
                {memberCount > 0 ? `${memberCount} community members` : 'Open community'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                Algorithm-free · 100% member-owned
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              href="/create-account?redirect=/dashboard/spaces"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity shadow-sm"
            >
              Join Space Free
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/login?redirect=/dashboard/spaces"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-border bg-background text-foreground text-sm font-medium hover:bg-muted transition-colors"
            >
              <LogIn className="w-4 h-4" />
              Sign In
            </Link>
            {hasMemberships && (
              <Link
                href="/support"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-sm font-semibold hover:bg-amber-500/15 transition-colors"
              >
                Unlock Member Rooms
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Main Split Explorer: Channel Sidebar + Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Sidebar: Channels + LEO Quick Greeter */}
        <aside className="lg:col-span-4 space-y-5">
          <div className="rounded-xl border border-border bg-card/70 p-4">
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground px-2 mb-3">
              Channels ({channels.length})
            </div>
            <nav className="space-y-1" aria-label="Space channels">
              {channels.map((ch) => {
                const isSelected = ch.name === activeChannelName
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setActiveChannelName(ch.name)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors text-left ${
                      isSelected
                        ? 'bg-primary text-primary-foreground'
                        : 'text-foreground hover:bg-muted/60'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      {ch.isPublicPreview ? (
                        <Hash className="w-4 h-4 shrink-0 opacity-80" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      )}
                      <span className="truncate">{ch.name}</span>
                    </span>
                    <span
                      className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded ${
                        isSelected
                          ? 'bg-primary-foreground/20 text-primary-foreground'
                          : ch.isPublicPreview
                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                            : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {ch.isPublicPreview ? 'Preview' : 'Members'}
                    </span>
                  </button>
                )
              })}
            </nav>
          </div>

          {/* LEO Community Greeter Quick-Ask Widget */}
          <div className="rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
              <Sparkles className="w-4 h-4" />
              Ask LEO — Community Greeter
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Curious what this community is about? Ask LEO anything about {portalName}&apos;s posts, videos, or events.
            </p>
            <form onSubmit={handleAskLeo} className="flex gap-2">
              <input
                type="text"
                value={leoQuestion}
                onChange={(e) => setLeoQuestion(e.target.value)}
                placeholder="Ask LEO a question..."
                className="flex-1 min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              <button
                type="submit"
                disabled={isAskingLeo || !leoQuestion.trim()}
                aria-label="Ask LEO"
                className="inline-flex items-center justify-center px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                {isAskingLeo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              </button>
            </form>
            {leoReply && (
              <div className="rounded-lg border border-border bg-background/90 p-3 text-xs text-foreground leading-relaxed whitespace-pre-wrap">
                {leoReply}
              </div>
            )}
            {leoError && (
              <div className="text-xs text-muted-foreground">
                {leoError}{' '}
                <Link href="/create-account?redirect=/dashboard/spaces" className="text-primary underline">
                  Join free
                </Link>
              </div>
            )}
          </div>
        </aside>

        {/* Main Feed Area */}
        <section className="lg:col-span-8 rounded-xl border border-border bg-card/70 flex flex-col overflow-hidden">
          {/* Channel Header */}
          <div className="px-5 py-4 border-b border-border bg-muted/30 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-foreground flex items-center gap-2">
                {activeChannel?.isPublicPreview ? (
                  <Hash className="w-4 h-4 text-primary shrink-0" />
                ) : (
                  <Lock className="w-4 h-4 text-muted-foreground shrink-0" />
                )}
                <span>{activeChannel?.name || 'welcome'}</span>
              </h2>
              {activeChannel?.description && (
                <p className="text-xs text-muted-foreground truncate mt-0.5">
                  {activeChannel.description}
                </p>
              )}
            </div>
            <span className="text-[11px] font-medium text-muted-foreground shrink-0">
              Read-only preview
            </span>
          </div>

          {/* Channel Body */}
          <div className="p-5 flex-1 space-y-4 min-h-[360px]">
            {!activeChannel?.isPublicPreview ? (
              <div className="py-12 text-center space-y-4 max-w-md mx-auto">
                <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto">
                  <Lock className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-bold text-foreground">
                  #{activeChannel?.name} is a Member Channel
                </h3>
                <p className="text-sm text-muted-foreground">
                  Create a free account or sign in to join #{activeChannel?.name}, post replies, and participate in live discussions.
                </p>
                <div className="flex items-center justify-center gap-3 pt-2">
                  <Link
                    href="/create-account?redirect=/dashboard/spaces"
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90"
                  >
                    Join Free to Unlock
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link
                    href="/login?redirect=/dashboard/spaces"
                    className="px-4 py-2.5 rounded-lg border border-border text-sm font-medium hover:bg-muted"
                  >
                    Sign In
                  </Link>
                </div>
              </div>
            ) : activeMessages.length === 0 ? (
              <div className="py-12 text-center space-y-3 max-w-md mx-auto">
                <p className="text-sm font-semibold text-foreground">
                  Start the conversation in #{activeChannel.name}
                </p>
                <p className="text-xs text-muted-foreground">
                  Join {portalName} to introduce yourself and connect with members.
                </p>
                <Link
                  href="/create-account?redirect=/dashboard/spaces"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90"
                >
                  Join Space Free
                </Link>
              </div>
            ) : (
              activeMessages.map((msg) => {
                const videoIds = extractYouTubeVideoIds(msg.text)
                return (
                  <article
                    key={msg.id}
                    className={`rounded-xl border p-4 space-y-2.5 ${
                      msg.isPinned
                        ? 'border-amber-500/35 bg-amber-500/5'
                        : 'border-border/80 bg-background/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm font-bold text-foreground truncate">
                          {msg.authorName}
                        </span>
                        {msg.isLeo && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                            <Sparkles className="w-2.5 h-2.5" />
                            LEO AI
                          </span>
                        )}
                        {msg.isPinned && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400">
                            <Pin className="w-2.5 h-2.5" />
                            Pinned
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-muted-foreground shrink-0">
                        {formatRelativeTime(msg.createdAt)}
                      </span>
                    </div>

                    <div className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed break-words">
                      {msg.text}
                    </div>

                    {videoIds.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        {videoIds.map((vid) => (
                          <div
                            key={vid}
                            className="aspect-video w-full overflow-hidden rounded-lg border border-border bg-black"
                          >
                            <iframe
                              src={`https://www.youtube-nocookie.com/embed/${vid}`}
                              title="Embedded YouTube video"
                              className="w-full h-full"
                              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                              allowFullScreen
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </article>
                )
              })
            )}
          </div>

          {/* Bottom 1-Click Join Gate Bar */}
          <div className="px-5 py-3.5 border-t border-border bg-muted/40 flex flex-col sm:flex-row items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              Want to reply in <strong className="text-foreground">#{activeChannel?.name}</strong> or join live voice rooms?
            </span>
            <Link
              href="/create-account?redirect=/dashboard/spaces"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 shrink-0"
            >
              Join Space to Post
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>
      </div>
    </div>
  )
}
