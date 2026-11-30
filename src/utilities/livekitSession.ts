/**
 * LiveKit Conferencing & Session Transcript Utilities
 *
 * - Builds optimal LiveKit RoomOptions (adaptiveStream, dynacast, 720p/30fps
 *   simulcast with maintain-framerate degradation preference) for smooth
 *   provider conferencing.
 * - Formats session exit summaries + captured transcript snippets for archiving
 *   into Spaces channel chat history.
 */
import { VideoPresets, type RoomOptions } from 'livekit-client'

export interface LiveKitTranscriptSnippet {
  id: string
  speaker: string
  text: string
  timestamp: string
}

export interface LiveKitSessionSummary {
  roomName: string
  durationSeconds: number
  participants: string[]
  transcriptSnippets: LiveKitTranscriptSnippet[]
}

/**
 * Recommended LiveKit RoomOptions for multi-party gated conferencing:
 *  - adaptiveStream: scales/pauses off-screen remote tracks automatically
 *  - dynacast: pauses unsubscribed simulcast layers on the publisher
 *  - videoCaptureDefaults: 720p capture with 540p/180p simulcast fallback layers
 *  - degradationPreference: 'maintain-framerate' to keep motion fluid
 *  - audioCaptureDefaults: echo cancellation + noise suppression + AGC
 */
export function buildOptimalLiveKitRoomOptions(): RoomOptions {
  return {
    adaptiveStream: { pixelDensity: 'screen' },
    dynacast: true,
    videoCaptureDefaults: {
      resolution: VideoPresets.h720.resolution,
    },
    audioCaptureDefaults: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    publishDefaults: {
      simulcast: true,
      videoSimulcastLayers: [VideoPresets.h540, VideoPresets.h180],
      degradationPreference: 'maintain-framerate',
    },
  }
}

export function formatCallDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const hrs = Math.floor(safe / 3600)
  const mins = Math.floor((safe % 3600) / 60)
  const secs = safe % 60
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`
  if (mins > 0) return `${mins}m ${secs}s`
  return `${secs}s`
}

/**
 * Format a LiveKit session exit + optional transcript archive for channel chat history.
 * Capped at `maxSnippets` (default 30) so long calls stay readable inside the message feed.
 */
export function formatLiveKitSessionArchiveMessage(
  summary?: LiveKitSessionSummary | null,
  maxSnippets = 30,
): string {
  if (!summary) {
    return '📞 Left the voice channel'
  }

  const parts: string[] = []
  const metaParts: string[] = []
  if (summary.durationSeconds > 0) {
    metaParts.push(`Duration: ${formatCallDuration(summary.durationSeconds)}`)
  }
  const uniqueParticipants = Array.from(
    new Set(summary.participants.map((p) => p.trim()).filter(Boolean)),
  )
  if (uniqueParticipants.length > 0) {
    metaParts.push(`Participants: ${uniqueParticipants.slice(0, 8).join(', ')}`)
  }

  parts.push(
    metaParts.length > 0
      ? `📞 Left the voice channel (${metaParts.join(' · ')})`
      : '📞 Left the voice channel',
  )

  const snippets = (summary.transcriptSnippets || []).filter((s) => s.text.trim())
  if (snippets.length > 0) {
    const shown = snippets.slice(0, maxSnippets)
    const lines = shown.map((s) => `• **${s.speaker || 'Participant'}**: ${s.text.trim()}`)
    const extra = snippets.length > shown.length ? `\n_(+${snippets.length - shown.length} more transcript lines)_` : ''
    parts.push('', '**Session Transcript Archive:**', ...lines)
    if (extra) parts.push(extra)
  }

  return parts.join('\n')
}
