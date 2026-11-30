'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  LiveKitRoom as LKRoom,
  RoomAudioRenderer,
  ControlBar,
  GridLayout,
  ParticipantTile,
  useTracks,
  useRoomContext,
  MediaDeviceMenu,
} from '@livekit/components-react'
import '@livekit/components-styles'
import { RoomEvent, Track, type Participant, type TranscriptionSegment } from 'livekit-client'
import { X, Maximize2, Minimize2, Settings2, FlipHorizontal, Captions } from 'lucide-react'
import {
  buildOptimalLiveKitRoomOptions,
  type LiveKitSessionSummary,
  type LiveKitTranscriptSnippet,
} from '@/utilities/livekitSession'

interface LiveKitRoomProps {
  /** LiveKit server URL (wss://) */
  url: string
  /** JWT token from /api/livekit/token */
  token: string
  /** Room name for display */
  roomName: string
  /** Called when user leaves the room (receives session summary + transcript snippets if any) */
  onLeave: (summary?: LiveKitSessionSummary) => void
  /** Start in full-screen overlay mode */
  fullScreen?: boolean
  /** Embedded mode — fills parent container (for applet content area) */
  embedded?: boolean
  /** Start with video enabled */
  initialVideo?: boolean
}

const MAX_TRANSCRIPT_SEGMENTS = 200

/**
 * Participant grid — renders video tiles for all tracks.
 */
function ParticipantGrid() {
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  )

  return (
    <GridLayout tracks={tracks} className="h-full w-full">
      <ParticipantTile />
    </GridLayout>
  )
}

/**
 * Device pickers + mirror toggle.
 */
function DevicePanel({ mirrored, onToggleMirror }: { mirrored: boolean; onToggleMirror: () => void }) {
  return (
    <div className="shrink-0 border-b border-border bg-muted/30 px-4 py-3">
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Mic</span>
          <MediaDeviceMenu kind="audioinput" />
        </label>
        <label className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Speaker</span>
          <MediaDeviceMenu kind="audiooutput" />
        </label>
        <label className="flex items-center gap-2">
          <span className="text-xs font-medium text-muted-foreground">Camera</span>
          <MediaDeviceMenu kind="videoinput" />
        </label>
        <button
          type="button"
          onClick={onToggleMirror}
          className={`flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs transition-colors ${
            mirrored ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted'
          }`}
          title="Flip your own preview horizontally"
        >
          <FlipHorizontal size={13} />
          Mirror my video
        </button>
      </div>
    </div>
  )
}

/**
 * Subscribes to LiveKit RoomEvent.TranscriptionReceived and participant joins
 * so session metadata and finalized transcript snippets are archived on disconnect.
 */
function RoomSessionTracker({
  participantsRef,
  transcriptRef,
  showCaptions,
}: {
  participantsRef: React.MutableRefObject<Set<string>>
  transcriptRef: React.MutableRefObject<LiveKitTranscriptSnippet[]>
  showCaptions: boolean
}) {
  const room = useRoomContext()
  const [liveLine, setLiveLine] = useState<{ speaker: string; text: string } | null>(null)
  const seenIdsRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    const recordParticipant = (p?: Participant) => {
      const label = (p?.name || p?.identity || '').trim()
      if (label) participantsRef.current.add(label)
    }

    if (room.localParticipant) recordParticipant(room.localParticipant)
    room.remoteParticipants.forEach((p) => recordParticipant(p))

    const onParticipantConnected = (p: Participant) => recordParticipant(p)

    const onTranscription = (
      segments: TranscriptionSegment[],
      participant?: Participant,
    ) => {
      const speaker = (participant?.name || participant?.identity || 'Speaker').trim()
      if (speaker) participantsRef.current.add(speaker)

      for (const seg of segments) {
        const text = (seg.text || '').trim()
        if (!text) continue
        setLiveLine({ speaker, text })
        if (seg.final && !seenIdsRef.current.has(seg.id)) {
          seenIdsRef.current.add(seg.id)
          transcriptRef.current.push({
            id: seg.id,
            speaker,
            text,
            timestamp: new Date().toISOString(),
          })
          if (transcriptRef.current.length > MAX_TRANSCRIPT_SEGMENTS) {
            transcriptRef.current.shift()
          }
        }
      }
    }

    room.on(RoomEvent.ParticipantConnected, onParticipantConnected)
    room.on(RoomEvent.TranscriptionReceived, onTranscription)
    return () => {
      room.off(RoomEvent.ParticipantConnected, onParticipantConnected)
      room.off(RoomEvent.TranscriptionReceived, onTranscription)
    }
  }, [room, participantsRef, transcriptRef])

  if (!showCaptions || !liveLine) return null

  return (
    <div className="shrink-0 border-t border-border/60 bg-black/75 px-3 py-1.5 text-xs text-white backdrop-blur-sm">
      <span className="font-semibold text-amber-300 mr-1.5">{liveLine.speaker}:</span>
      <span>{liveLine.text}</span>
    </div>
  )
}

/**
 * Everything inside <LKRoom>, in one place.
 */
function RoomBody({
  showDeviceSettings,
  mirrored,
  onToggleMirror,
  showGrid = true,
  showCaptions,
  participantsRef,
  transcriptRef,
}: {
  showDeviceSettings: boolean
  mirrored: boolean
  onToggleMirror: () => void
  showGrid?: boolean
  showCaptions: boolean
  participantsRef: React.MutableRefObject<Set<string>>
  transcriptRef: React.MutableRefObject<LiveKitTranscriptSnippet[]>
}) {
  return (
    <div className={`flex h-full min-h-0 flex-col ${mirrored ? '' : 'angel-lk-unmirrored'}`}>
      <RoomAudioRenderer />
      {showDeviceSettings && <DevicePanel mirrored={mirrored} onToggleMirror={onToggleMirror} />}
      {showGrid && (
        <div className="min-h-0 flex-1">
          <ParticipantGrid />
        </div>
      )}
      <RoomSessionTracker
        participantsRef={participantsRef}
        transcriptRef={transcriptRef}
        showCaptions={showCaptions}
      />
      <div className="shrink-0">
        <ControlBar
          variation="minimal"
          controls={{ camera: true, microphone: true, screenShare: true, leave: true, settings: false }}
        />
      </div>
    </div>
  )
}

/**
 * LiveKitRoom — Wraps the LiveKit React components for voice/video in a channel.
 *
 * Uses optimal RoomOptions (adaptiveStream, dynacast, 720p/540p/180p simulcast
 * with maintain-framerate) and archives session duration + finalized transcripts
 * into chat history on disconnect.
 */
export function LiveKitRoom({
  url,
  token,
  roomName,
  onLeave,
  fullScreen: initialFullScreen = false,
  embedded = false,
  initialVideo = false,
}: LiveKitRoomProps) {
  const [isFullScreen, setIsFullScreen] = useState(initialFullScreen)
  const [isConnected, setIsConnected] = useState(false)
  const [showDeviceSettings, setShowDeviceSettings] = useState(false)
  const [showCaptions, setShowCaptions] = useState(true)
  const [mirrored, setMirrored] = useState(true)

  const connectedAtRef = useRef<number | null>(null)
  const participantsRef = useRef<Set<string>>(new Set())
  const transcriptRef = useRef<LiveKitTranscriptSnippet[]>([])
  const leftOnceRef = useRef(false)

  const roomOptions = useMemo(() => buildOptimalLiveKitRoomOptions(), [])

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('angel.livekit.mirror')
      if (saved !== null) setMirrored(saved === '1')
    } catch {
      // Private mode; the default stands.
    }
  }, [])

  const toggleMirror = useCallback(() => {
    setMirrored((prev) => {
      const next = !prev
      try {
        window.localStorage.setItem('angel.livekit.mirror', next ? '1' : '0')
      } catch {
        // Not worth failing a call over.
      }
      return next
    })
  }, [])

  const handleConnected = useCallback(() => {
    setIsConnected(true)
    if (!connectedAtRef.current) {
      connectedAtRef.current = Date.now()
    }
  }, [])

  const handleDisconnect = useCallback(() => {
    if (leftOnceRef.current) return
    leftOnceRef.current = true
    setIsConnected(false)
    const durationSeconds = connectedAtRef.current
      ? Math.max(0, Math.round((Date.now() - connectedAtRef.current) / 1000))
      : 0
    onLeave({
      roomName,
      durationSeconds,
      participants: Array.from(participantsRef.current),
      transcriptSnippets: [...transcriptRef.current],
    })
  }, [onLeave, roomName])

  // Escape key exits full-screen
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullScreen) {
        setIsFullScreen(false)
      }
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [isFullScreen])

  // Single <LKRoom> instance — toggles fixed fullscreen CSS instead of remounting a duplicate connection
  const containerClass = isFullScreen
    ? 'fixed inset-0 z-[100] flex flex-col bg-background'
    : embedded
      ? 'flex min-h-0 flex-1 flex-col overflow-hidden bg-background'
      : 'absolute inset-x-0 bottom-0 z-50 flex flex-col border-t border-border bg-background'

  const style = !isFullScreen && !embedded ? { height: '280px' } : undefined

  return (
    <div className={containerClass} style={style}>
      {/* Header bar */}
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <div className="flex items-center gap-2">
          <div className={`h-2.5 w-2.5 rounded-full ${isConnected ? 'bg-green-500' : 'bg-amber-500 animate-pulse'}`} />
          <span className="text-sm font-medium text-foreground">
            {isConnected ? roomName : 'Connecting...'}
          </span>
          {isConnected && (
            <span className="rounded-full bg-green-500/10 px-2 py-0.5 text-[10px] font-medium text-green-600 dark:text-green-400">
              HD · Adaptive
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowCaptions(!showCaptions)}
            className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${showCaptions ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
            title={showCaptions ? 'Hide live captions' : 'Show live captions'}
          >
            <Captions size={14} />
          </button>
          <button
            type="button"
            onClick={() => setShowDeviceSettings(!showDeviceSettings)}
            className={`flex h-7 w-7 items-center justify-center rounded-md transition-colors ${showDeviceSettings ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
            title="Device settings"
          >
            <Settings2 size={14} />
          </button>
          <button
            type="button"
            onClick={() => setIsFullScreen(!isFullScreen)}
            className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            title={isFullScreen ? 'Exit full-screen (Esc)' : 'Full-screen'}
          >
            {isFullScreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
          <button
            type="button"
            onClick={handleDisconnect}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-red-600 hover:bg-red-500/10 dark:text-red-400 transition-colors"
            title="Leave call"
          >
            <X size={14} />
            <span>Leave</span>
          </button>
        </div>
      </div>

      {/* Single LiveKit room instance */}
      <LKRoom
        serverUrl={url}
        token={token}
        video={initialVideo}
        audio={true}
        options={roomOptions}
        onConnected={handleConnected}
        onDisconnected={handleDisconnect}
        data-lk-theme="default"
        className="min-h-0 flex-1 overflow-hidden"
      >
        <RoomBody
          showDeviceSettings={showDeviceSettings}
          mirrored={mirrored}
          onToggleMirror={toggleMirror}
          showGrid={embedded || isFullScreen}
          showCaptions={showCaptions}
          participantsRef={participantsRef}
          transcriptRef={transcriptRef}
        />
      </LKRoom>
    </div>
  )
}
