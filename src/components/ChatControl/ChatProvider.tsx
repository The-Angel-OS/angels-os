'use client'

import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react'
import type { ReactNode } from 'react'
import { useChat } from './useChat'
import { useReadState, type ReadStateApi } from './useReadState'
import { usePathname } from 'next/navigation'
import { getSurface, setSurface, subscribeSurface } from './surfaceStore'
import { parseSpacesDeepLink } from './deepLink'
import type { ChatMessage, ChatChannel, ChatSpace } from './types'

// Use relative URLs so fetch always targets the current domain/subdomain.
// See useChat.ts for full explanation — NEXT_PUBLIC_SERVER_URL breaks on
// tenant subdomains because it's baked at build time to the main domain.
const SERVER_URL = ''

// ─── Context Shape ───────────────────────────────────────────────

export interface ChatContextValue {
  // Current navigation
  activeSpaceId: string | null
  activeChannelSlug: string
  setActiveSpace: (spaceId: string) => void

  // Spaces + Channels
  spaces: ChatSpace[]
  channels: ChatChannel[]
  dmChannels: ChatChannel[]
  /** The signed-in user — a DM is labelled by whoever ISN'T this. */
  userId: string
  isLoadingChannels: boolean

  // Messages
  messages: ChatMessage[]
  isLoading: boolean
  isLoadingMore: boolean
  hasMore: boolean
  sendMessage: (
    content: string,
    files?: File[],
    existingMedia?: Array<{ id: number | string; url: string; alt?: string }>,
  ) => Promise<void>
  loadMoreMessages: () => Promise<void>

  // DM shortcuts
  leoDMChannel: ChatChannel | null
  openDM: (userId: string) => void

  // View mode
  activeView: 'full' | 'sidebar' | 'bubble' | null
  setActiveView: (view: 'full' | 'sidebar' | 'bubble' | null) => void

  // Channel management
  createChannel: (name: string, type?: string, description?: string) => Promise<ChatChannel | null>
  deleteChannel: (channelId: string) => Promise<boolean>
  switchChannel: (slug: string) => void

  // Read state — `channels` and `dmChannels` already carry `unreadCount`; these
  // are for the pieces a badge cannot express.
  /** Server's cap, so a badge can say "99+" instead of a bare 99. */
  unreadCap: number
  /** Where the active channel's "new since" divider goes. Null = nothing new. */
  lastReadAt: string | null
  /** Mark a channel read up to now. Monotonic server-side, so spam is harmless. */
  markRead: (channel: string) => void
}

const ChatContext = createContext<ChatContextValue | null>(null)

/**
 * Hook to consume ChatProvider context.
 * Returns null if no provider is available (e.g., on public pages).
 */
export function useChatContext(): ChatContextValue | null {
  return useContext(ChatContext)
}

/**
 * Hook that requires ChatProvider context.
 * Throws if no provider found (use only inside dashboard layout).
 */
export function useRequiredChatContext(): ChatContextValue {
  const ctx = useContext(ChatContext)
  if (!ctx) {
    throw new Error('useRequiredChatContext must be used within a ChatProvider')
  }
  return ctx
}

// ─── Provider Component ──────────────────────────────────────────

interface ChatProviderProps {
  children: ReactNode
  tenantId: string
  dmSpaceId?: string
  defaultSpaceId?: string
  spaces: ChatSpace[]
  userId: string
}

export function ChatProvider({
  children,
  tenantId,
  dmSpaceId,
  defaultSpaceId,
  spaces,
  userId,
}: ChatProviderProps) {
  // A `/dashboard/spaces/<spaceId>/<channelId>` URL is the AUTHORITATIVE initial
  // surface — captured once at mount, before any URL-sync can rewrite it. It must
  // beat the persisted surface (a prior visit) and defaultSpaceId, or a shared
  // deep link silently bounces to whatever space you last had open.
  const [initialDeepLink] = useState(() =>
    parseSpacesDeepLink(typeof window !== 'undefined' ? window.location.pathname : null),
  )

  // Initial Surface: deep-link URL wins, then the shared store (survives navigation
  // across the separate ChatProvider mounts), then defaultSpaceId on first ever use.
  const [activeSpaceId, setActiveSpaceId] = useState<string | null>(
    () => initialDeepLink?.spaceId || getSurface().spaceId || defaultSpaceId || null,
  )
  const [activeView, setActiveView] = useState<'full' | 'sidebar' | 'bubble' | null>(null)
  const [dmChannels, setDmChannels] = useState<ChatChannel[]>([])
  const [leoDMChannel, setLeoDMChannel] = useState<ChatChannel | null>(null)
  const leoResolvedRef = useRef(false)
  // Local channel slug — NOT redundant with chat.activeChannel.
  // Breaks the circular dependency: effectiveSpaceId → useChat → effectiveSpaceId.
  // Updated synchronously in switchChannel before chat.switchChannel propagates.
  const [activeChannelSlugLocal, setActiveChannelSlugLocal] = useState<string>(
    () => getSurface().channelSlug || '',
  )

  // Publish the deep-link space to the shared surface on mount so the sibling
  // DashboardProvider restores the SAME space — otherwise its restore effect reads
  // the stale persisted spaceId and pushes it back into us (the two providers
  // reconcile through surfaceStore). Children mount before parents, so this lands
  // before DashboardProvider's restore runs.
  useEffect(() => {
    if (initialDeepLink?.spaceId) setSurface({ spaceId: initialDeepLink.spaceId })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ─── Effective Space ID ───────────────────────────────────────
  // When the active channel is a DM, route queries to the DM space
  // instead of the visually active space. This fixes the bug where
  // DM messages were invisible because useChat queried the wrong space.
  const effectiveSpaceId = useMemo(() => {
    if (!activeChannelSlugLocal) return activeSpaceId
    if (leoDMChannel && activeChannelSlugLocal === leoDMChannel.slug) {
      return leoDMChannel.spaceId || dmSpaceId || activeSpaceId
    }
    const isDM = dmChannels.find((c) => c.slug === activeChannelSlugLocal)
    // Route to the DM channel's OWN home (post-fold: the AI Bus; pre-fold: the
    // legacy DM space) — each DM row carries its spaceId, so this survives the fold.
    if (isDM) return isDM.spaceId || dmSpaceId || activeSpaceId
    return activeSpaceId
  }, [activeChannelSlugLocal, activeSpaceId, dmSpaceId, dmChannels, leoDMChannel])

  // The core useChat hook drives messages/channels for the effective space+channel.
  // channelSpaceId is always the visually-active space so the sidebar channel list
  // stays stable when effectiveSpaceId switches to dmSpaceId for DM routing.
  // dmSlugs: a DM's slug is never in the active space's channel list (it lives in
  // the AI Bus), so useChat's resolved-channel gate has to be told about them or
  // it refuses to load any DM's history.
  const dmSlugs = useMemo(() => {
    const set = new Set(dmChannels.map((c) => c.slug))
    if (leoDMChannel?.slug) set.add(leoDMChannel.slug)
    return Array.from(set)
  }, [dmChannels, leoDMChannel])
  const chat = useChat(
    effectiveSpaceId || undefined,
    undefined,
    { tenantId, channelSpaceId: activeSpaceId || undefined, dmSlugs },
  )

  // ─── Load DM channels + resolve LEO DM (sequential to prevent race) ───
  useEffect(() => {
    if (!tenantId || !userId) return

    // Load all DM channels first, then resolve LEO DM and merge.
    // This eliminates the race condition where two concurrent effects
    // could clobber each other's state updates.
    //
    // If dmSpaceId is not available (new account, ensureDMSpace failed server-side),
    // we skip the DM channel list but still attempt LEO DM resolution — the
    // find-or-create endpoint internally calls ensureDMSpace.
    const loadDMs = async () => {
      try {
        // Step 1: Load MY DM channels — GLOBAL by membership, and genuinely global
        // this time. This query used to AND `where[tenant][equals]`, which is the
        // whole reason a DM opened from one portal was invisible from another: the
        // channel carries the tenant it was MINTED in, so Ken starting a thread
        // from Clearwater put tenant 5 on it, and Tyler — sitting in WDEG — asked
        // for tenant 11 and got nothing. She still saw LEO only because the LEO DM
        // is resolved separately by find-or-create, which already looks up globally
        // by slug.
        //
        // The rest of the stack had already made this decision and the client
        // never caught up: findOrCreateDM looks up globally ("a DM is the user's,
        // not a tenant's"), channels OPT OUT of the multi-tenant plugin's access
        // AND (`useTenantAccess: false`), and buildChannelReadFilter's DM branch is
        // `{ type: 'dm', members: { in: [user.id] } }` with no tenant clause at all.
        // Membership is the gate, and it is enforced server-side.
        //
        // Each row carries its own spaceId for message routing.
        let deduped: ChatChannel[] = []
        {
          const res = await fetch(
            `${SERVER_URL}/api/channels?where[type][equals]=dm&where[members][in]=${userId}&depth=1&sort=-updatedAt&limit=50`,
            { credentials: 'include' },
          )
          const data = res.ok ? await res.json() : null
          const mapped: ChatChannel[] = (data?.docs || []).map((ch: any) => ({
            id: String(ch.id),
            name: ch.name || 'DM',
            slug: ch.slug,
            type: 'dm' as const,
            spaceId: String(typeof ch.space === 'object' ? ch.space?.id : ch.space),
            source: ch.source || 'native',
            members: Array.isArray(ch.members)
              ? ch.members.map((m: any) =>
                  typeof m === 'object'
                    ? { id: String(m.id), name: m.name, email: m.email }
                    : { id: String(m) },
                )
              : [],
          }))

          // Deduplicate by slug (keep first occurrence — most recently updated)
          const seen = new Set<string>()
          deduped = mapped.filter((ch) => {
            if (seen.has(ch.slug)) return false
            seen.add(ch.slug)
            return true
          })
        }

        // Step 2: Resolve LEO DM (find-or-create)
        // This works even without dmSpaceId — the endpoint internally provisions the DM space
        if (!leoResolvedRef.current) {
          leoResolvedRef.current = true
          try {
            const leoRes = await fetch(`${SERVER_URL}/api/dm/find-or-create`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ targetUserId: 'leo', tenantId }),
            })
            const leoData = leoRes.ok ? await leoRes.json() : null
            if (leoData?.channel) {
              // IMPORTANT: Prefer `leoData.dmSpaceId` (the channel's ACTUAL home space
              // returned by /api/dm/find-or-create) over the current portal's `dmSpaceId`
              // prop! A user's private `dm-{userId}-leo` channel is global across portals,
              // so using the current portal's DM space caused the dashboard sidebar to query
              // a different space than the brochure FloatingBubble on other portals.
              const rawChannelSpace =
                typeof leoData.channel.space === 'object'
                  ? leoData.channel.space?.id
                  : leoData.channel.space
              const leoSpaceId = String(leoData.dmSpaceId || rawChannelSpace || dmSpaceId || '')
              const leoCh: ChatChannel = {
                id: String(leoData.channel.id),
                name: leoData.channel.name || 'LEO',
                slug: leoData.channel.slug,
                type: 'dm',
                spaceId: leoSpaceId,
                source: leoData.channel.source || 'native',
                members: leoData.channel.members,
              }
              setLeoDMChannel(leoCh)

              // Merge LEO DM into list if not already present
              if (!deduped.find((c) => c.id === leoCh.id)) {
                deduped.unshift(leoCh)
              }
              // Auto-switch to LEO DM if no channel is currently active — UNLESS a
              // channel was deep-linked. Jumping to LEO here would make MultiChannelChat
              // rewrite the URL to the LEO DM and stomp the link before it resolves.
              if (!activeChannelSlugLocal && !initialDeepLink?.channelToken) {
                setActiveChannelSlugLocal(leoCh.slug)
                chat.switchChannel(leoCh.slug)
              }
            }
          } catch (err) {
            console.warn('[ChatProvider] Failed to resolve LEO DM:', err)
          }
        }

        setDmChannels(deduped)
      } catch (err) {
        console.warn('[ChatProvider] Failed to load DM channels:', err)
      }
    }

    loadDMs()
  }, [tenantId, dmSpaceId, userId])

  // ─── Navigation helpers ─────────────────────────────────────

  // Refs mirror the active selection so the surface subscriber can compare without
  // stale closures and skip re-applying a change this mount just made.
  const activeSpaceRef = useRef(activeSpaceId)
  const activeChannelRef = useRef(activeChannelSlugLocal)
  useEffect(() => { activeSpaceRef.current = activeSpaceId }, [activeSpaceId])
  useEffect(() => { activeChannelRef.current = activeChannelSlugLocal }, [activeChannelSlugLocal])

  const setActiveSpace = useCallback(
    (spaceId: string) => {
      activeSpaceRef.current = spaceId
      setActiveSpaceId(spaceId)
      setSurface({ spaceId }) // publish to the shared store (persist + sync other views)
    },
    [],
  )

  // Read state is set up further down — it needs the channel lists, which are
  // built after this. A ref bridges the gap so switchChannel can clear a badge
  // without moving the hook above its own inputs.
  const readStateRef = useRef<ReadStateApi | null>(null)

  // switchChannel is the single API for changing channels.
  // Updates local slug (for effectiveSpaceId) and delegates to chat.switchChannel
  // which aborts in-flight streams and resets messages/poll state.
  const switchChannel = useCallback(
    (slug: string) => {
      activeChannelRef.current = slug
      setActiveChannelSlugLocal(slug)
      chat.switchChannel(slug)
      setSurface({ channelSlug: slug }) // publish to the shared store
      // Drop the badge now. The server mark follows on a delay (see
      // useReadState) but a badge that lingers after you click is the single
      // most annoying thing an unread system can do.
      readStateRef.current?.clearLocal(slug)
    },
    [chat.switchChannel],
  )

  // The URL is a NAVIGATION source, not just an initial one.
  //
  // `initialDeepLink` is read once, at mount. But moving between spaces in the
  // dashboard is client-side routing — the provider never unmounts, so after the
  // first navigation the URL said one thing and this state said another. Open the
  // LEO sidebar on /dashboard/spaces/6/17 and the selector showed whatever the
  // persisted surface last held (usually the LEO DM), not the channel you were
  // looking at. Both views were, in fact, in lock-step — with each other, and
  // wrong.
  //
  // Re-reading on every pathname change closes it, and publishing through
  // setActiveSpace/switchChannel means the twin view follows for free: the
  // surface subscriber below is already the sync mechanism. Guarded on "differs
  // from current" so this never loops with the URL-writing the chat does itself.
  const pathname = usePathname()
  useEffect(() => {
    const link = parseSpacesDeepLink(pathname)
    if (!link) return

    if (link.spaceId && link.spaceId !== activeSpaceRef.current) {
      activeSpaceRef.current = link.spaceId
      setActiveSpaceId(link.spaceId)
      setSurface({ spaceId: link.spaceId })
    }

    if (!link.channelToken) return
    // The URL carries a channel ID; state carries a slug. Match on either, so a
    // link built from an id and a link built from a slug both resolve.
    const known = [...chat.channels, ...dmChannels]
    const match = known.find(
      (c) => c.id === link.channelToken || c.slug === link.channelToken,
    )
    if (match && match.slug !== activeChannelRef.current) {
      activeChannelRef.current = match.slug
      setActiveChannelSlugLocal(match.slug)
      chat.switchChannel(match.slug)
      setSurface({ channelSlug: match.slug })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, chat.channels, dmChannels])

  // Subscribe to the shared Surface: when ANOTHER mount (the side viewer, another
  // tab) changes the space/channel, mirror it here so both views stay in lock-step.
  // The ref guards skip changes this mount originated (no feedback loop).
  useEffect(() => {
    return subscribeSurface((s) => {
      if (s.spaceId && s.spaceId !== activeSpaceRef.current) {
        activeSpaceRef.current = s.spaceId
        setActiveSpaceId(s.spaceId)
      }
      if (s.channelSlug && s.channelSlug !== activeChannelRef.current) {
        activeChannelRef.current = s.channelSlug
        setActiveChannelSlugLocal(s.channelSlug)
        chat.switchChannel(s.channelSlug)
      }
    })
  }, [chat.switchChannel])

  const openDM = useCallback(
    (targetUserId: string) => {
      // NOT gated on dmSpaceId. The endpoint calls ensureDMSpace and returns the
      // authoritative id, which is why the LEO path below already works without
      // it — but openDM required it, so the one case that always lacks it (a
      // user with no DMs yet, i.e. everyone's FIRST message to a person) did
      // nothing at all when clicked.
      if (!tenantId) return

      fetch(`${SERVER_URL}/api/dm/find-or-create`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId, tenantId }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.channel) {
            const ch: ChatChannel = {
              id: data.channel.id,
              name: data.channel.name,
              slug: data.channel.slug,
              type: 'dm',
              // The server's answer wins: it just provisioned or resolved the space.
              spaceId: data.dmSpaceId || dmSpaceId,
              source: data.channel.source || 'native',
              members: data.channel.members,
            }
            setDmChannels((prev) => {
              if (prev.find((c) => c.id === ch.id)) return prev
              return [ch, ...prev]
            })
            // Navigate to DM channel — effectiveSpaceId handles space routing
            setActiveChannelSlugLocal(ch.slug)
            chat.switchChannel(ch.slug)
          }
        })
        .catch((err) => {
          console.warn('[ChatProvider] openDM failed:', err)
        })
    },
    [dmSpaceId, tenantId, chat.switchChannel],
  )

  // ─── Read state ─────────────────────────────────────────────
  // Every channel the user can see, DMs included. `useChat`'s poll only covers
  // the channel in front of you, which is precisely where unread ISN'T.
  const readState = useReadState(
    useMemo(
      () => [...chat.channels.map((c) => c.slug), ...dmChannels.map((c) => c.slug)].filter(Boolean),
      [chat.channels, dmChannels],
    ),
    chat.activeChannel,
    // The newest message actually on screen — see useReadState for why this is
    // not `now`.
    useMemo(() => {
      const last = chat.messages[chat.messages.length - 1]
      if (!last?.timestamp) return null
      const t = last.timestamp instanceof Date ? last.timestamp : new Date(last.timestamp)
      return Number.isNaN(t.getTime()) ? null : t.toISOString()
    }, [chat.messages]),
  )

  readStateRef.current = readState

  const channelsWithUnread = useMemo(
    () => chat.channels.map((c) => ({ ...c, unreadCount: readState.unread[c.slug] || 0 })),
    [chat.channels, readState.unread],
  )
  const dmChannelsWithUnread = useMemo(
    () => dmChannels.map((c) => ({ ...c, unreadCount: readState.unread[c.slug] || 0 })),
    [dmChannels, readState.unread],
  )

  // ─── Context Value ──────────────────────────────────────────
  // Memoized to prevent cascading re-renders across all consumers.
  const value: ChatContextValue = useMemo(
    () => ({
      activeSpaceId,
      activeChannelSlug: chat.activeChannel,
      setActiveSpace,

      spaces,
      userId,
      channels: channelsWithUnread,
      dmChannels: dmChannelsWithUnread,
      isLoadingChannels: chat.isLoadingChannels,

      messages: chat.messages,
      isLoading: chat.isLoading,
      isLoadingMore: chat.isLoadingMore,
      hasMore: chat.hasMore,
      sendMessage: chat.sendMessage,
      loadMoreMessages: chat.loadMoreMessages,

      leoDMChannel,
      openDM,

      activeView,
      setActiveView,

      createChannel: chat.createChannel,
      deleteChannel: chat.deleteChannel,
      switchChannel,

      unreadCap: readState.cap,
      lastReadAt: readState.lastReadAt,
      markRead: readState.markRead,
    }),
    [
      activeSpaceId,
      chat.activeChannel,
      setActiveSpace,
      spaces,
      userId,
      channelsWithUnread,
      dmChannelsWithUnread,
      chat.isLoadingChannels,
      chat.messages,
      chat.isLoading,
      chat.isLoadingMore,
      chat.hasMore,
      chat.sendMessage,
      chat.loadMoreMessages,
      leoDMChannel,
      openDM,
      activeView,
      setActiveView,
      chat.createChannel,
      chat.deleteChannel,
      switchChannel,
      readState.cap,
      readState.lastReadAt,
      readState.markRead,
    ],
  )

  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>
}
