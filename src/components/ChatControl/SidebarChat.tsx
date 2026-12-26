'use client'

import React, { useState, useEffect } from 'react'
import { verifiedLeo } from '@/utilities/privateChannel'
import { Backdrop } from '@/components/Backdrop'
import { LeoScope } from './LeoScope'
import { MessageList } from './MessageList'
import { MessageInput } from './MessageInput'
import Link from 'next/link'
import { useChat } from './useChat'
import { useChatContext } from './ChatProvider'
import { useMediaQuery } from '@/utilities/useMediaQuery'
import type { ChatControlProps } from './types'

// The Leo panel never reads or changes the user's Spaces selection.
export function SidebarChat({ tenantId, userId, className = '' }: ChatControlProps) {
  const dm = useChatContext()?.leoDMChannel
  const route = verifiedLeo(userId, dm?.slug, dm?.spaceId)
  return (
    <Panel mode="sidebar"
      key={[tenantId, userId, route?.spaceId].join('.')}
      tenantId={tenantId}
      userId={userId}
      className={className}
      spaceId={route?.spaceId}
      channelSlug={route?.slug}
    />
  )
}
function Panel({ tenantId, userId, className, spaceId, channelSlug }: ChatControlProps) {
  const [isExpanded, setIsExpanded] = useState(false)

  const isMobile = useMediaQuery('(max-width: 1023px)')
  const toggle = React.useRef<HTMLButtonElement>(null)
  const panelKey = userId && tenantId ? 'leo.panel.' + tenantId + '.' + userId : ''
  const [restored, setRestored] = useState('')
  useEffect(() => {
    try {
      setIsExpanded(!!panelKey && localStorage.getItem(panelKey) === 'open')
    } catch {
      setIsExpanded(false)
    }
    setRestored(panelKey)
    const handle = (event: KeyboardEvent) => {
      if (event.repeat || event.defaultPrevented || event.isComposing) return
      if (event.key === 'Escape') setIsExpanded(false)
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'l') {
        event.preventDefault()
        toggle.current?.click()
      }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [panelKey])
  useEffect(() => {
    if (panelKey && restored === panelKey) {
      try {
        localStorage.setItem(panelKey, isExpanded ? 'open' : 'closed')
      } catch {}
    }
  }, [isExpanded, panelKey, restored])

  const {
    messages,
    isLoading,
    isLoadingMore,
    hasMore,
    sendMessage,
    loadMoreMessages,
    activeChannel,
  } = useChat(spaceId, channelSlug, { tenantId, privateUser: userId })
  const ready = !!(spaceId && tenantId && userId && channelSlug && activeChannel === channelSlug)
  useEffect(() => {
    function ask(e: Event) {
      const text = (e as CustomEvent).detail?.text
      if (typeof text !== 'string' || !text.trim()) return
      setIsExpanded(true)
      if (ready) void sendMessage(text.trim())
    }
    window.addEventListener('leo:ask', ask)
    return () => window.removeEventListener('leo:ask', ask)
  }, [ready, sendMessage])

  // Lock body scroll when mobile overlay is open
  useEffect(() => {
    if (isMobile && isExpanded) {
      document.body.style.overflow = 'hidden'
      return () => {
        document.body.style.overflow = ''
      }
    }
  }, [isMobile, isExpanded])

  const lastReply = [...messages].reverse().find((m) => m.role === 'leo')?.id
  const [unread, setUnread] = useState(false)
  useEffect(() => {
    if (!panelKey || !lastReply || !activeChannel) {
      setUnread(false)
      return
    }
    const key = panelKey + '.seen.' + activeChannel
    try {
      const seen = localStorage.getItem(key)
      if (!seen || isExpanded) localStorage.setItem(key, String(lastReply))
      setUnread(!isExpanded && !!seen && seen !== String(lastReply))
    } catch {
      setUnread(false)
    }
  }, [panelKey, lastReply, activeChannel, isExpanded])

  return (
    <>
      {/* Toggle Button — always visible */}
      <button
        ref={toggle}
        aria-expanded={isExpanded}
        aria-keyshortcuts="Control+Shift+L Meta+Shift+L"
        onClick={() => {
          const next = !isExpanded
          setIsExpanded(next)
        }}
        className={`fixed right-0 top-1/2 z-40 -translate-y-1/2 flex items-center justify-center rounded-l-lg border border-r-0 border-border bg-background shadow-md transition-colors hover:bg-muted active:bg-muted/80 ${
          isMobile ? 'h-14 w-10' : 'h-12 w-8'
        }`}
        title={isExpanded ? 'Close LEO' : 'Chat with LEO'}
        aria-label={
          isExpanded
            ? 'Close LEO panel'
            : unread
              ? 'Open LEO panel, unread reply'
              : 'Open LEO panel'
        }
      >
        {unread && !isExpanded && (
          <span className="absolute left-1 top-1 h-2 w-2 rounded-full bg-amber-400" />
        )}
        {isExpanded ? (
          <svg
            className="h-4 w-4 text-muted-foreground"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5l7 7-7 7" />
          </svg>
        ) : (
          <svg
            className="h-4 w-4 text-primary"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"
            />
          </svg>
        )}
      </button>

      {/* Mobile backdrop */}
      <Backdrop
        isOpen={isMobile && isExpanded}
        onClick={() => setIsExpanded(false)}
        zIndex="z-30"
        opacity="bg-black/40"
      />

      {/* Chat Panel — full-width on mobile, w-96 on desktop.
          pointer-events-none when collapsed prevents the off-screen panel from
          intercepting touches on mobile (iOS Safari hit-tests fixed+transformed
          elements at their pre-transform position). */}
      <div
        className={`fixed right-0 top-0 z-30 h-full transform border-l border-border bg-background shadow-2xl transition-transform duration-300 ease-in-out ${
          isMobile ? 'w-full' : 'w-96'
        } ${isExpanded ? 'translate-x-0' : 'translate-x-full pointer-events-none'} ${className}`}
      >
        <div className="flex h-full flex-col">
          {/* Header */}
          <div className="shrink-0 border-b border-border">
            <div className="flex justify-between p-3">
              {ready ? (
                <Link href={'/dashboard/spaces/' + spaceId + '/' + channelSlug}>
                  Private Leo · Open in Spaces ↗
                </Link>
              ) : (
                <span role="status">Private Leo unavailable. Reopen after signing in.</span>
              )}
              <button onClick={() => setIsExpanded(false)}>Close</button>
            </div>
          </div>
          {ready && (
            <>
              {' '}
              {/* Messages */}
              <LeoScope userId={userId} tenantId={tenantId} spaceId={spaceId} channel={activeChannel}/>
              <MessageList
                messages={messages}
                isLoading={isLoading}
                isLoadingMore={isLoadingMore}
                hasMore={hasMore}
                onLoadMore={loadMoreMessages}
              />
              {/* Input — spaceId/channelSlug unlock the attach + reuse-media controls
              (canReuse gate); without them the sidebar composer was text-only
              while the full Spaces chat had the whole surface. tenantId scopes
              the media library picker to the current portal. */}
              <MessageInput
                onSend={sendMessage}
                disabled={isLoading}
                spaceId={spaceId}
                channelSlug={activeChannel}
                tenantId={tenantId}
                placeholder={`Ask LEO anything...`}
              />
            </>
          )}
        </div>
      </div>
    </>
  )
}
