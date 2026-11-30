import { describe, it, expect } from 'vitest'
import { extractFilesFromMessages, resolveChannelSlugParam } from '@/utilities/channelFiles'

describe('FilesBrowser — LEO & Uploaded Images Extraction', () => {
  it('resolves numeric deep-link channel IDs (e.g. /dashboard/spaces/6/79) to channel slug', () => {
    const channels = [
      { id: 78, slug: 'general' },
      { id: 79, slug: 'leo' },
    ]
    expect(resolveChannelSlugParam('79', channels)).toBe('leo')
    expect(resolveChannelSlugParam('leo', channels)).toBe('leo')
    expect(resolveChannelSlugParam('general', channels)).toBe('general')
  })

  it('extracts LEO-generated markdown images, bare R2 URLs, content.images, and attachments without duplicates', () => {
    const docs = [
      {
        id: 101,
        channel: 'leo',
        messageType: 'ai_agent',
        createdAt: '2026-11-29T20:00:00Z',
        content: {
          type: 'text',
          text: 'Here is your generated banner:\n![Clearwater Sunset](https://media.spacesangels.com/sunset.png)\nURL: https://media.spacesangels.com/sunset.png',
        },
      },
      {
        id: 102,
        channel: 'leo',
        messageType: 'user',
        author: { name: 'Kenneth' },
        createdAt: '2026-11-29T19:55:00Z',
        content: {
          type: 'text',
          text: 'Can you edit this photo?',
          images: [{ url: 'https://media.spacesangels.com/upload-1.webp', alt: 'My upload' }],
        },
      },
      {
        id: 103,
        channel: 'leo',
        messageType: 'user',
        author: { name: 'Kenneth' },
        createdAt: '2026-11-29T19:50:00Z',
        attachments: [
          { media: 2860, caption: 'Unpopulated media ID' },
          {
            media: {
              id: 2861,
              url: 'https://media.spacesangels.com/flyer.pdf',
              filename: 'flyer.pdf',
              mimeType: 'application/pdf',
              filesize: 42000,
            },
          },
        ],
        content: { type: 'text', text: 'Attached flyer + image' },
      },
    ]

    const files = extractFilesFromMessages(docs, 'leo')
    expect(files).toHaveLength(4)

    // 1. LEO markdown image (deduplicated against bare URL)
    expect(files[0]).toMatchObject({
      url: 'https://media.spacesangels.com/sunset.png',
      authorName: 'LEO',
      isImage: true,
      caption: 'Clearwater Sunset',
    })

    // 2. User content.images upload
    expect(files[1]).toMatchObject({
      url: 'https://media.spacesangels.com/upload-1.webp',
      authorName: 'Kenneth',
      isImage: true,
      caption: 'My upload',
    })

    // 3. Unpopulated numeric attachment media ID
    expect(files[2]).toMatchObject({
      url: '/api/media/file/2860',
      isImage: true,
    })

    // 4. Populated PDF attachment
    expect(files[3]).toMatchObject({
      url: 'https://media.spacesangels.com/flyer.pdf',
      filename: 'flyer.pdf',
      isImage: false,
    })
  })
})
