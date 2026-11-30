import { describe, it, expect, vi } from 'vitest'
import { chatReactHandler, toggleReactionMap } from '@/endpoints/chat-react'
import { togglePollVote, type ChannelPoll } from '@/components/ChatControl/applets/PollsBoard'

describe('Spaces Punchlist #20.1 — Persisted Emoji Reactions', () => {
  it('toggles reactions on and off cleanly without mutating prior map', () => {
    const first = toggleReactionMap(undefined, '🔥', '3')
    expect(first).toEqual({ '🔥': ['3'] })

    const second = toggleReactionMap(first, '🔥', '15')
    expect(second).toEqual({ '🔥': ['3', '15'] })

    const removed = toggleReactionMap(second, '🔥', '3')
    expect(removed).toEqual({ '🔥': ['15'] })

    const empty = toggleReactionMap(removed, '🔥', '15')
    expect(empty).toEqual({})
  })

  it('enforces auth (401), emoji allowlist (400), and persists to message.content.metadata.reactions', async () => {
    expect((await chatReactHandler({ user: null, payload: {} } as never)).status).toBe(401)

    const badEmoji = await chatReactHandler({
      user: { id: 3 },
      json: async () => ({ messageId: 10, emoji: '💀' }),
      payload: {},
    } as never)
    expect(badEmoji.status).toBe(400)

    const updateMock = vi.fn().mockResolvedValue({})
    const okRes = await chatReactHandler({
      user: { id: 3 },
      json: async () => ({ messageId: '42', emoji: '👍' }),
      payload: {
        findByID: vi.fn().mockResolvedValue({
          id: 42,
          content: { text: 'Hello bridge', metadata: { agentName: 'LEO' } },
        }),
        update: updateMock,
      },
    } as never)
    expect(okRes.status).toBe(200)
    const json = await okRes.json()
    expect(json.reactions).toEqual({ '👍': ['3'] })
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: 'messages',
        id: 42,
        data: {
          content: {
            text: 'Hello bridge',
            metadata: { agentName: 'LEO', reactions: { '👍': ['3'] } },
          },
        },
      }),
    )
  })
})

describe('Spaces Punchlist #20.2 — Channel Polls', () => {
  const basePoll: ChannelPoll = {
    id: 'poll_1',
    question: 'Next livestream topic?',
    allowMultiple: false,
    closed: false,
    createdAt: '2026-11-30T00:00:00.000Z',
    options: [
      { id: 'a', label: 'Florida Coast', votes: [] },
      { id: 'b', label: 'Mobile Studio Gear', votes: [] },
    ],
  }

  it('switches single-choice vote cleanly and respects allowMultiple & closed flags', () => {
    const v1 = togglePollVote(basePoll, 'a', '3')
    expect(v1.options[0].votes).toEqual(['3'])
    expect(v1.options[1].votes).toEqual([])

    const v2 = togglePollVote(v1, 'b', '3')
    expect(v2.options[0].votes).toEqual([])
    expect(v2.options[1].votes).toEqual(['3'])

    const multi = togglePollVote({ ...v2, allowMultiple: true }, 'a', '3')
    expect(multi.options[0].votes).toEqual(['3'])
    expect(multi.options[1].votes).toEqual(['3'])

    const closed = togglePollVote({ ...multi, closed: true }, 'a', '99')
    expect(closed.options[0].votes).toEqual(['3'])
  })
})
