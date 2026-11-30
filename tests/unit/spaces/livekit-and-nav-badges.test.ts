import { describe, it, expect } from 'vitest'
import {
  buildOptimalLiveKitRoomOptions,
  formatCallDuration,
  formatLiveKitSessionArchiveMessage,
} from '@/utilities/livekitSession'
import { injectPagesUnderHome, isMembersOnlyAccess } from '@/utilities/pagesNav'

describe('LiveKit optimal conferencing & transcript archiving', () => {
  it('builds optimal RoomOptions with adaptiveStream, dynacast, and maintain-framerate simulcast', () => {
    const opts = buildOptimalLiveKitRoomOptions()
    expect(opts.adaptiveStream).toEqual({ pixelDensity: 'screen' })
    expect(opts.dynacast).toBe(true)
    expect(opts.publishDefaults?.simulcast).toBe(true)
    expect(opts.publishDefaults?.degradationPreference).toBe('maintain-framerate')
    expect(opts.publishDefaults?.videoSimulcastLayers?.length).toBe(2)
    expect(opts.audioCaptureDefaults?.echoCancellation).toBe(true)
  })

  it('formats call duration cleanly', () => {
    expect(formatCallDuration(42)).toBe('42s')
    expect(formatCallDuration(125)).toBe('2m 5s')
    expect(formatCallDuration(3665)).toBe('1h 1m 5s')
  })

  it('archives session exit message and transcript snippets cleanly', () => {
    expect(formatLiveKitSessionArchiveMessage()).toBe('📞 Left the voice channel')

    const msg = formatLiveKitSessionArchiveMessage({
      roomName: 'platform-community-general',
      durationSeconds: 312,
      participants: ['Kenneth', 'LEO', 'Kenneth'],
      transcriptSnippets: [
        { id: '1', speaker: 'Kenneth', text: 'Welcome everyone to the call.', timestamp: '2026-11-29T00:00:00Z' },
        { id: '2', speaker: 'LEO', text: 'Recording key action items now.', timestamp: '2026-11-29T00:00:05Z' },
      ],
    })

    expect(msg).toContain('Duration: 5m 12s')
    expect(msg).toContain('Participants: Kenneth, LEO')
    expect(msg).toContain('**Session Transcript Archive:**')
    expect(msg).toContain('• **Kenneth**: Welcome everyone to the call.')
    expect(msg).toContain('• **LEO**: Recording key action items now.')
  })
})

describe('Header nav membersOnly page badges', () => {
  it('marks non-public pages as membersOnly on both dropdown children and top-level items', () => {
    expect(isMembersOnlyAccess('public')).toBe(false)
    expect(isMembersOnlyAccess(null)).toBe(false)
    expect(isMembersOnlyAccess('members')).toBe(true)
    expect(isMembersOnlyAccess('good_standing')).toBe(true)

    const baseNav = [
      { id: 'home', link: { type: 'custom', label: 'Home', url: '/' } },
      { id: 'vault', link: { type: 'custom', label: 'Vault', url: '/vault' } },
    ]
    const pages = [
      { id: 1, slug: 'about', title: 'About', access: 'public' },
      { id: 2, slug: 'member-lounge', title: 'Member Lounge', access: 'members' },
      { id: 3, slug: 'vault', title: 'Vault', access: 'members' },
    ]

    const result = injectPagesUnderHome(baseNav, pages, { excludeTopLevel: true })
    const home = result.find((i) => i.link.url === '/')
    const vault = result.find((i) => i.link.url === '/vault')

    expect(vault?.membersOnly).toBe(true)
    const loungeChild = home?.children?.find((c: any) => c.link.url === '/member-lounge')
    const aboutChild = home?.children?.find((c: any) => c.link.url === '/about')
    expect(loungeChild?.membersOnly).toBe(true)
    expect(aboutChild?.membersOnly).toBeUndefined()
  })
})
