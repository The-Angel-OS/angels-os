'use client'

import React, { useState, useEffect } from 'react'
import { Hash, ChevronDown } from 'lucide-react'
import { Backdrop } from '@/components/Backdrop'
import { MessageList } from './MessageList'
import { MessageInput } from './MessageInput'
import { SpaceSelector } from './SpaceSelector'
import { useChat } from './useChat'
import { useChatContext } from './ChatProvider'
import { useMediaQuery } from '@/utilities/useMediaQuery'
import type { ChatControlProps } from './types'

/**
 * SidebarChat — Dashboard right-panel LEO chat.
 *
 * Desktop: collapsible panel (w-96) that slides in from the right.
 * Mobile: full-screen overlay with backdrop.
 *
 * Sprint 12: Consumes ChatProvider when available for persistent LEO DMs.
 * Falls back to direct useChat() when no provider (safety net).
 */
export function SidebarChat({
  spaceId,
  channelSlug = 'general',
  tenantId,
  userId,
  className = '',
}: ChatControlProps) {
  const [isExpanded, setIsExpanded] = useState(false)
  const [showChannelMenu, setShowChannelMenu] = useState(false)
  const isMobile = useMediaQuery('(max-width: 1023px)')
  const toggle = React.useRef<HTMLButtonElement>(null)
  const panelKey = userId && tenantId ? 'leo.panel.' + tenantId + '.' + userId : ''
  const [restored, setRestored] = useState('')
  useEffect(() => {
    try { setIsExpanded(!!panelKey && localStorage.getItem(panelKey) === 'open') }
    catch { setIsExpanded(false) }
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
      try { localStorage.setItem(panelKey, isExpanded ? 'open' : 'closed') } catch {}
    }
  }, [isExpanded, panelKey, restored])

  // Try ChatProvider context first (persistent LEO DM)
  const chatCtx = useChatContext()

  // Determine which state source to use
  const hasProvider = chatCtx !== null
  const leoDM = chatCtx?.leoDMChannel

  // Fallback: direct useChat ONLY when no ChatProvider is mounted (avoid
  // background polling against #general when ChatProvider is active).
  const directChat = useChat(hasProvider ? undefined : spaceId, channelSlug)

  // If provider is available and has LEO DM, default to it on mount (unless a
  // Spaces deep-link URL is currently active) so the LEO sidebar always opens
  // on the exact same private `dm-{userId}-leo` channel as the brochure bubble.
  useEffect(() => {
    if (hasProvider && leoDM && chatCtx) {
      const onSpacesDeepLink =
        typeof window !== 'undefined' && /\/dashboard\/spaces\/\d+\//.test(window.location.pathname)
      if (!onSpacesDeepLink) {
        chatCtx.switchChannel(leoDM.slug)
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasProvider, leoDM?.slug])

  // Select the right state source
  const messages = hasProvider ? chatCtx!.messages : directChat.messages
  const channels = hasProvider ? chatCtx!.channels : directChat.channels
  const activeChannel = hasProvider ? chatCtx!.activeChannelSlug : directChat.activeChannel
  const isLoading = hasProvider ? chatCtx!.isLoading : directChat.isLoading
  const isLoadingChannels = hasProvider ? chatCtx!.isLoadingChannels : directChat.isLoadingChannels
  const isLoadingMore = hasProvider ? chatCtx!.isLoadingMore : directChat.isLoadingMore
  const hasMore = hasProvider ? chatCtx!.hasMore : directChat.hasMore
  const sendMessage = hasProvider ? chatCtx!.sendMessage : directChat.sendMessage
  const switchChannel = hasProvider ? chatCtx!.switchChannel : directChat.switchChannel
  const loadMoreMessages = hasProvider ? chatCtx!.loadMoreMessages : directChat.loadMoreMessages

  // Space switching (for SpaceSelector dropdown)
  const spaces = hasProvider ? chatCtx!.spaces : []
  const setActiveSpace = hasProvider ? chatCtx!.setActiveSpace : () => {}
  const activeSpaceId = hasProvider ? chatCtx!.activeSpaceId : spaceId

  // External seed: a `leo:ask` event (e.g. from the first-run driver card) opens
  // the panel and sends a starter message, so a button elsewhere in the dashboard
  // can hand a conversation off to LEO. Detail: { text: string }.
  useEffect(() => {
    function onAsk(e: Event) {
      const text = (e as CustomEvent).detail?.text
      if (typeof text !== 'string' || !text.trim()) return
      setIsExpanded(true)
      if (hasProvider && leoDM) switchChannel(leoDM.slug)
      // Let the panel mount / channel switch settle before sending.
      setTimeout(() => sendMessage(text.trim()), 200)
    }
    window.addEventListener('leo:ask', onAsk)
    return () => window.removeEventListener('leo:ask', onAsk)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasProvider, leoDM?.slug])

  // Lock body scroll when mobile overlay is open
  useEffect(() => {
    if (isMobile && isExpanded) {
      document.body.style.overflow = 'hidden'
      return () => {
        document.body.style.overflow = ''
      }
    }
  }, [isMobile, isExpanded])

  const lastReply = [...messages].reverse().find(m => m.role === 'leo')?.id
  const [unread, setUnread] = useState(false)
  useEffect(() => {
    if (!panelKey || !lastReply || !activeChannel) { setUnread(false); return }
    const key = panelKey + '.seen.' + activeChannel
    try {
      const seen = localStorage.getItem(key)
      if (!seen || isExpanded) localStorage.setItem(key, String(lastReply))
      setUnread(!isExpanded && !!seen && seen !== String(lastReply))
    } catch { setUnread(false) }
  }, [panelKey, lastReply, activeChannel, isExpanded])

  const activeChannelData = channels.find((c) => c.slug === activeChannel)
  // The header follows the ACTIVE channel, not merely the existence of a LEO DM —
  // otherwise switching channels changed the messages but left the label stuck on "LEO DM".
  const isLeoDM = Boolean(leoDM && activeChannel === leoDM.slug)
  const displayName = isLeoDM ? 'LEO DM' : activeChannelData?.name || activeChannel || 'general'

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
          // Whenever the LEO sidebar is opened outside a Spaces deep-link, ensure it
          // lands on the user's canonical private `dm-{userId}-leo` channel (synced
          // with the brochure FloatingBubble) instead of a stale #general channel.
          if (next && hasProvider && leoDM && chatCtx) {
            const onSpacesDeepLink =
              typeof window !== 'undefined' &&
              /\/dashboard\/spaces\/\d+\//.test(window.location.pathname)
            if (!onSpacesDeepLink && chatCtx.activeChannelSlug !== leoDM.slug) {
              chatCtx.switchChannel(leoDM.slug)
            }
          }
        }}
        className={`fixed right-0 top-1/2 z-40 -translate-y-1/2 flex items-center justify-center rounded-l-lg border border-r-0 border-border bg-background shadow-md transition-colors hover:bg-muted active:bg-muted/80 ${
          isMobile ? 'h-14 w-10' : 'h-12 w-8'
        }`}
        title={isExpanded ? 'Close LEO' : 'Chat with LEO'}
        aria-label={isExpanded ? 'Close LEO panel' : unread ? 'Open LEO panel, unread reply' : 'Open LEO panel'}
      >
        {unread && !isExpanded && <span className="absolute left-1 top-1 h-2 w-2 rounded-full bg-amber-400" />}
        {isExpanded ? (
          <svg className="h-4 w-4 text-muted-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 5l7 7-7 7" />
          </svg>
        ) : (
          <svg className="h-4 w-4 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
          </svg>
        )}
      </button>

      {/* Mobile backdrop */}
      <Backdrop isOpen={isMobile && isExpanded} onClick={() => setIsExpanded(false)} zIndex="z-30" opacity="bg-black/40" />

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
            {/* Top row: Space selector + close button */}
            <div className="flex items-center justify-between px-2 pt-2">
              <div className="min-w-0 flex-1">
                {spaces.length > 0 && activeSpaceId ? (
                  <SpaceSelector
                    spaces={spaces}
                    activeSpaceId={activeSpaceId}
                    onSelect={setActiveSpace}
                    compact
                  />
                ) : (
                  <div className="flex items-center gap-2 px-3 py-2">
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10">
                      <svg className="h-3.5 w-3.5 text-primary" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                      </svg>
                    </div>
                    <span className="text-sm font-semibold text-foreground">LEO</span>
                  </div>
                )}
              </div>
              <button
                onClick={() => setIsExpanded(false)}
                className={`shrink-0 flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors ${
                  isMobile ? 'h-8 w-8' : 'h-6 w-6'
                }`}
                title="Close"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Bottom row: Channel selector */}
            <div className="px-4 pb-2">
              <div className="relative">
                <button
                  onClick={() => setShowChannelMenu(!showChannelMenu)}
                  className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                >
                  {isLeoDM ? (
                    <span className="truncate max-w-[180px]">LEO DM</span>
                  ) : (
                    <>
                      <Hash size={10} />
                      <span className="truncate max-w-[180px]">{displayName}</span>
                    </>
                  )}
                  {channels.length > 1 && <ChevronDown size={10} />}
                </button>
                {showChannelMenu && !isLoadingChannels && channels.length > 1 && (
                  <div className="absolute left-0 top-full z-50 mt-1 w-48 rounded-lg border border-border bg-background shadow-lg py-1">
                    {/* Show LEO DM at the top if available */}
                    {leoDM && (
                      <button
                        onClick={() => {
                          switchChannel(leoDM.slug)
                          setShowChannelMenu(false)
                        }}
                        className={`flex w-full items-center gap-2 px-3 py-1.5 text-xs transition-colors ${
                          leoDM.slug === activeChannel
                            ? 'bg-primary/10 text-primary font-medium'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                        }`}
                      >
                        <svg className="h-2.5 w-2.5" fill="currentColor" viewBox="0 0 24 24">
                          <circle cx="12" cy="12" r="10" />
                        </svg>
                        LEO DM
                      </button>
                    )}
                    {channels.map((ch) => (
                      <button
                        key={ch.id}
                        onClick={() => {
                          switchChannel(ch.slug)
                          setShowChannelMenu(false)
                        }}
                        className={`flex w-full items-center gap-2 px-3 py-1.5 text-xs transition-colors ${
                          ch.slug === activeChannel
                            ? 'bg-primary/10 text-primary font-medium'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                        }`}
                      >
                        <Hash size={10} />
                        {ch.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Messages */}
          <MessageList messages={messages} isLoading={isLoading} isLoadingMore={isLoadingMore} hasMore={hasMore} onLoadMore={loadMoreMessages} />

          {/* Input — spaceId/channelSlug unlock the attach + reuse-media controls
              (canReuse gate); without them the sidebar composer was text-only
              while the full Spaces chat had the whole surface. tenantId scopes
              the media library picker to the current portal. */}
          <MessageInput
            onSend={sendMessage}
            disabled={isLoading}
            spaceId={isLeoDM && leoDM?.spaceId ? leoDM.spaceId : activeSpaceId}
            channelSlug={activeChannel}
            tenantId={tenantId}
            placeholder={`Ask LEO anything...`}
          />
        </div>
      </div>
    </>
  )
}
