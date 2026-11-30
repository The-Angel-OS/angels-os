import { describe, it, expect, vi } from 'vitest'
import {
  extractYouTubeVideoIds,
  isPublicPreviewChannel,
  buildWelcomeMessageContent,
  ensureWelcomeThread,
} from '@/utilities/spacesMoat'

describe('Sprint I — Community Spaces Moat Utilities', () => {
  describe('extractYouTubeVideoIds', () => {
    it('extracts unique video IDs from watch, youtu.be, shorts, and live URLs', () => {
      const text = [
        'Watch https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s',
        'Duplicate https://youtu.be/dQw4w9WgXcQ',
        'Short https://youtube.com/shorts/abcdefghijk?feature=share',
        'Third https://www.youtube.com/live/1234567890A',
      ].join('\n')

      // Default cap is 2 embeds per message
      expect(extractYouTubeVideoIds(text)).toEqual(['dQw4w9WgXcQ', 'abcdefghijk'])
      expect(extractYouTubeVideoIds(text, 3)).toEqual([
        'dQw4w9WgXcQ',
        'abcdefghijk',
        '1234567890A',
      ])
    })

    it('returns empty array for plain text or invalid URLs', () => {
      expect(extractYouTubeVideoIds('Hello world, no videos here!')).toEqual([])
      expect(extractYouTubeVideoIds(null)).toEqual([])
      expect(extractYouTubeVideoIds('https://youtube.com/watch?v=short')).toEqual([])
    })
  })

  describe('isPublicPreviewChannel', () => {
    it('allows welcome, announcements, general, and community channels', () => {
      expect(isPublicPreviewChannel('welcome', 'announcements')).toBe(true)
      expect(isPublicPreviewChannel('announcements', 'announcements')).toBe(true)
      expect(isPublicPreviewChannel('general', 'general')).toBe(true)
      expect(isPublicPreviewChannel('community', 'social')).toBe(true)
    })

    it('blocks private, DM, premium, support, and admin channels', () => {
      expect(isPublicPreviewChannel('dm-1-2', 'general')).toBe(false)
      expect(isPublicPreviewChannel('premium', 'general')).toBe(false)
      expect(isPublicPreviewChannel('private-lounge', 'general')).toBe(false)
      expect(isPublicPreviewChannel('orders', 'support')).toBe(false)
      expect(isPublicPreviewChannel('general', 'support')).toBe(false)
      expect(isPublicPreviewChannel('admin-ops', 'team')).toBe(false)
    })
  })

  describe('buildWelcomeMessageContent & ensureWelcomeThread', () => {
    it('builds a LEO Community Greeter message listing non-welcome channels', () => {
      const msg = buildWelcomeMessageContent('Clearwater Cruisin', [
        'welcome',
        'announcements',
        'general',
        'community',
      ])
      expect(msg).toContain('Clearwater Cruisin')
      expect(msg).toContain('LEO')
      expect(msg).toContain('#announcements')
      expect(msg).toContain('#general')
      expect(msg).not.toContain('• **#welcome**')
    })

    it('seeds a pinned welcome message once and skips if #welcome already has messages', async () => {
      const createMock = vi.fn().mockResolvedValue({ id: 901 })
      const findMock = vi
        .fn()
        .mockResolvedValueOnce({ docs: [] })
        .mockResolvedValueOnce({ docs: [{ id: 901 }] })

      const fakePayload = {
        find: findMock,
        create: createMock,
        findByID: vi.fn().mockResolvedValue({ name: 'Test Portal' }),
      } as any

      const first = await ensureWelcomeThread(fakePayload, {
        spaceId: 10,
        tenantId: 1,
        portalName: 'Test Portal',
        channelNames: ['welcome', 'general'],
      })
      expect(first).toEqual({ created: true, messageId: 901 })
      expect(createMock).toHaveBeenCalledTimes(1)
      const createArg = createMock.mock.calls[0][0]
      expect(createArg.collection).toBe('messages')
      expect(createArg.data.channel).toBe('welcome')
      expect(createArg.data.content.metadata.pinned).toBe(true)
      expect(createArg.data.content.metadata.isLeoGreeter).toBe(true)

      const second = await ensureWelcomeThread(fakePayload, {
        spaceId: 10,
        tenantId: 1,
        portalName: 'Test Portal',
      })
      expect(second).toEqual({ created: false, messageId: 901 })
      expect(createMock).toHaveBeenCalledTimes(1)
    })
  })
})
