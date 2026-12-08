'use client'

import React, { useState } from 'react'
import Link from 'next/link'
import { Lock, Radio, Ticket, Video } from 'lucide-react'
import { LiveKitRoom } from '@/components/ChatControl/LiveKitRoom'

export interface EventLiveKitStageProps {
  eventId: number | string
  eventTitle: string
  isPaidEvent: boolean
  priceLabel?: string | null
  isAuthenticated: boolean
}

/**
 * Ticket-gated LiveKit virtual stage mounted on `/events/[slug]` for virtual and
 * hybrid events. Calls `POST /api/livekit/token` with `{ eventId }` so only
 * confirmed ticket holders, registered attendees, or event hosts can join.
 */
export const EventLiveKitStage: React.FC<EventLiveKitStageProps> = ({
  eventId,
  eventTitle,
  isPaidEvent,
  priceLabel,
  isAuthenticated,
}) => {
  const [joining, setJoining] = useState(false)
  const [session, setSession] = useState<{
    url: string
    token: string
    roomName: string
    role?: string
  } | null>(null)
  const [gateError, setGateError] = useState<{
    message: string
    requiresTicket?: boolean
    requiresRegistration?: boolean
  } | null>(null)

  const handleJoin = async () => {
    setJoining(true)
    setGateError(null)
    try {
      const res = await fetch('/api/livekit/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventId }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean
        url?: string
        token?: string
        roomName?: string
        role?: string
        error?: string
        requiresTicket?: boolean
        requiresRegistration?: boolean
      }
      if (!res.ok || !data.token || !data.url) {
        setGateError({
          message: data.error || 'Unable to join this live event room.',
          requiresTicket: data.requiresTicket,
          requiresRegistration: data.requiresRegistration,
        })
        return
      }
      setSession({
        url: data.url,
        token: data.token,
        roomName: data.roomName || eventTitle,
        role: data.role,
      })
    } catch {
      setGateError({ message: 'Network error connecting to LiveKit stage.' })
    } finally {
      setJoining(false)
    }
  }

  if (session) {
    return (
      <div className="my-6 overflow-hidden rounded-xl border border-primary/40 bg-black shadow-lg">
        <div className="flex items-center justify-between border-b border-white/10 bg-slate-950 px-4 py-2 text-xs text-slate-200">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <Radio className="h-3.5 w-3.5 text-red-400 animate-pulse" />
            Live Stage: {eventTitle}
          </span>
          {session.role === 'host' && (
            <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-300">
              Host Access
            </span>
          )}
        </div>
        <div className="h-[460px] w-full">
          <LiveKitRoom
            url={session.url}
            token={session.token}
            roomName={session.roomName}
            embedded
            onLeave={() => setSession(null)}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="my-6 rounded-xl border border-border bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 p-5 text-slate-100 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
              <Video className="h-3 w-3" />
              LiveKit Virtual Room
            </span>
            {isPaidEvent && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                <Lock className="h-3 w-3" />
                Ticket Gated{priceLabel ? ` · ${priceLabel}` : ''}
              </span>
            )}
          </div>
          <h3 className="text-base font-bold text-white">Join the Live Event Stage</h3>
          <p className="text-xs text-slate-300 max-w-xl">
            {isPaidEvent
              ? 'Live audio/video access is reserved for confirmed ticket holders and event hosts.'
              : 'Registered attendees and hosts can join the interactive LiveKit room directly in-browser.'}
          </p>
        </div>

        {isAuthenticated ? (
          <button
            type="button"
            onClick={handleJoin}
            disabled={joining}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-sm transition hover:opacity-90 disabled:opacity-50"
          >
            <Video className="h-3.5 w-3.5" />
            {joining ? 'Verifying Access...' : 'Join Live Room'}
          </button>
        ) : (
          <Link
            href="/login"
            className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/20"
          >
            <Lock className="h-3.5 w-3.5" />
            Sign In to Join
          </Link>
        )}
      </div>

      {gateError && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-200">
          <span className="flex items-center gap-2">
            <Ticket className="h-4 w-4 shrink-0 text-amber-300" />
            {gateError.message}
          </span>
          {(gateError.requiresTicket || gateError.requiresRegistration) && (
            <span className="font-semibold text-amber-100">
              Complete registration in the sidebar →
            </span>
          )}
        </div>
      )}
    </div>
  )
}
