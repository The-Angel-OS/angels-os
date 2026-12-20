/**
 * Angel OS 1-to-1 Application & Dashboard Map Manifest
 *
 * Canonical, machine-readable architectural truth layer that mirrors every
 * Creator Studio sidebar surface (`nav-config.ts`), all 8 Spaces applets,
 * LiveKit conferencing, Dual-Rail Payments, POD Print Shop, Brochure Site,
 * and Super-Admin Platform Ops 1-to-1.
 *
 * Powers `/dashboard/learn` for humans AND serves as a zero-hallucination
 * self-knowledge & gap-tracking meta-layer for LEO and engineering agents.
 */

export const APP_MAP_VERSION = '2026.12.10-r1'
export const APP_MAP_UPDATED_AT = '2026-12-10'

export type AppMapSectionKey =
  | 'STUDIO'
  | 'CONTENT'
  | 'MONETIZE'
  | 'AUDIENCE'
  | 'SETTINGS'
  | 'SUPPORT'
  | 'ACCOUNT'
  | 'BROCHURE'
  | 'NIMUE'
  | 'PLATFORM_OPS'

export type AppMapRole =
  | 'guest'
  | 'free_member'
  | 'paid_member'
  | 'tenant_admin'
  | 'super_admin'

export type AppMapStatus = 'live_verified' | 'wired_untested' | 'partial_gap'

export interface AppMapEntry {
  id: string
  section: AppMapSectionKey
  title: string
  route: string
  status: AppMapStatus
  summary: string
  screenshotPath: string
  roles: AppMapRole[]
  capabilities: string[]
  manages: string[]
  events: string[]
  logsTo: string[]
  endpoints: string[]
  testSuites: string[]
  gaps: string[]
  superAdminOnly?: boolean
}

export const APP_MAP_SECTIONS: ReadonlyArray<{
  key: AppMapSectionKey
  label: string
  description: string
  superAdminOnly?: boolean
}> = [
  { key: 'STUDIO', label: 'STUDIO', description: 'Command center, Spaces (8 applets + LiveKit + LEO), and live site preview' },
  { key: 'CONTENT', label: 'CONTENT', description: 'Pages, Menu Editor, Posts & Videos, Media, Comments, Works, KDP Book Studio, Chronicle & Recycle Bin' },
  { key: 'MONETIZE', label: 'MONETIZE', description: 'Memberships, Shop & POD Print Shop, Events & LiveKit Paywall, and Bookings' },
  { key: 'AUDIENCE', label: 'AUDIENCE', description: 'Members & Team, CRM Contacts, Drip Sequences, and Traffic Analytics' },
  { key: 'SUPPORT', label: 'SUPPORT', description: 'ServiceNow-lite Incident Ticketing & Staff Resolution Queue' },
  { key: 'SETTINGS', label: 'SETTINGS', description: '6-Tab Settings Hub, Permissions Matrix, Site Blueprints, and URL Redirects' },
  { key: 'ACCOUNT', label: 'ACCOUNT', description: 'Personal profile, order history, shipping addresses, and /dashboard/learn' },
  { key: 'BROCHURE', label: 'BROCHURE SITE', description: 'Public Home, Daily Précis, 3D Globe Atlas, Watch Pane, Public Spaces Preview, and /start' },
  { key: 'NIMUE', label: 'NIMUE MOBILE', description: 'Capacitor Android/iOS Companion (v1.2.92): Switchboard, Unified Circle & Member Search, Swipe Posts, Multi-Channel Media, Snap & Sync & Play Billing' },
  {
    key: 'PLATFORM_OPS',
    label: 'PLATFORM OPS',
    description: 'Internal Starfleet operator consoles gated strictly to super_admin',
    superAdminOnly: true,
  },
] as const

export const APP_MAP_ENTRIES: readonly AppMapEntry[] = [
  // ── STUDIO ────────────────────────────────────────────────────────────────
  {
    id: 'studio-overview',
    section: 'STUDIO',
    title: 'Overview',
    route: '/dashboard',
    status: 'live_verified',
    summary: 'Creator Studio home cockpit with KPI cards, quick actions, active incidents, and portal status.',
    screenshotPath: '/docs/screenshots/studio-overview.png',
    roles: ['free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    capabilities: [
      'Tenant-scoped KPI summary strip (Posts, Orders, Members, Open Support Incidents)',
      'Quick-launch creator cards (New Post, Manage Pages, Open Spaces, Settings)',
      'Active portal plan & fee tier indicator',
    ],
    manages: ['Portal KPIs', 'Quick-launch creator actions', 'Open incident counters'],
    events: ['Reads tenant-scoped counts via Payload Local API', 'Resolves active portal plan capabilities'],
    logsTo: ['site_visits'],
    endpoints: ['/api/health', '/api/tickets-ops/mine'],
    testSuites: ['tests/unit/pages/dashboardOverview.test.ts', 'scripts/security-audit.mjs'],
    gaps: [],
  },
  {
    id: 'studio-spaces',
    section: 'STUDIO',
    title: 'Spaces — Messaging, 8 Applets & LEO',
    route: '/dashboard/spaces',
    status: 'partial_gap',
    summary: 'Real-time multi-channel community hub with 8 pluggable applets (Chat, Files, Kanban Tasks, LiveKit Calls, Notes, Book Viewer, Polls, Sanctuary Match-3 Arcade) plus Private LEO DM.',
    screenshotPath: '/docs/screenshots/studio-spaces.png',
    roles: ['free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    capabilities: [
      'Chat Applet: real-time messaging, @mentions autocomplete (members + @LEO), persisted emoji reactions, pinned messages banner, in-channel search, inline youtube-nocookie.com embeds, R2 Rotate (-90°/+90°) in ImageLightbox, and per-space Email Copies (Off / @mentions / All / Daily digest)',
      'Private LEO DM (`dm-{userId}-leo`): isolated per-user AI channel powered by 28 modular creator tools + live Postgres RAG (11,480+ transcript chunks) + Pattern 1 server-emitted `clientDirectives[]` protocol + streamlined health briefings (no unprompted federation nagging)',
      'Files Applet (`FolderOpen`): Google Photos-style infinite MediaBrowser with Prev/Next lightbox & info drawer',
      'Tasks Applet (`CheckSquare`): live 3-column Kanban TaskBoard per channel',
      'LiveKit Conferencing (`Headphones`): adaptiveStream + dynacast + 720p/540p/180p simulcast, single-connection fullscreen, live captions, and call-exit transcript archiving into chat history',
      'Notes Applet (`ListTree`): hierarchical NotesTree docs with cross-subdomain auth',
      'Book Viewer (`BookOpen`): structured multi-chapter reader / Chronicle output viewer',
      'Polls Applet (`BarChart2`): live channel PollsBoard with instant vote tallying',
      'Arcade Applet (`Gamepad2`): Sanctuary Match-3 60fps HiDPI Canvas game with leaderboard sync',
    ],
    manages: ['Spaces', 'Channels', 'Messages', 'SpaceMemberships', 'Reactions', 'Polls', 'Tasks', 'LiveKit rooms'],
    events: [
      'POST /api/chat/send parses @mentions, dispatches non-blocking email copies, and invokes LEO on @LEO or dm-*-leo',
      'POST /api/chat/react persists emoji reactions in content.metadata.reactions',
      'POST /api/livekit/token issues short-lived LiveKit JWT scoped to {tenantSlug}-{spaceSlug}-{channelSlug}',
      'Daily `spaces-digest` cron compiles email rollups for opted-in members',
    ],
    logsTo: ['messages collection', 'Spaces #harvester-log / #uap-wire', 'AI Bus #scheduler'],
    endpoints: [
      '/api/chat/send',
      '/api/chat/react',
      '/api/livekit/token',
      '/api/livekit/webhook',
      '/api/spaces-ops/digest-cron',
      '/api/game-ops/*',
    ],
    testSuites: [
      'tests/unit/utilities/leoOqtaneTools.test.ts',
      'tests/unit/utilities/clientDirectives.test.ts',
      'tests/unit/utilities/constitutional-prompt.test.ts',
      'scripts/security-audit.mjs',
    ],
    gaps: [
      'Threaded replies (Slack/Discord side-thread drawer) and unread @mention badge counts are still on the Phase 3 backlog',
      'LiveKit server-side STT Agent worker not yet deployed (RoomEvent.TranscriptionReceived relies on external agent or browser captions)',
      'Move Channel Between Spaces action and Rich Typing Indicators + Presence Online/Idle dots in Member Directory not yet built',
      'Dynamic Pluggable Surface Manifest registry (so external MCP apps can register new AppletBar icons without core edits) pending',
    ],
  },
  {
    id: 'studio-livekit',
    section: 'STUDIO',
    title: 'LiveKit Conferencing & Event Paywall Gating',
    route: '/dashboard/spaces',
    status: 'live_verified',
    summary: 'Real-time WebRTC audio/video rooms powered by LiveKit Cloud/Server (`livekit-server-sdk`), supporting both Space Memberships (`{tenant}-{space}-{channel}`) and Ticket-Gated Virtual Events (`{tenant}-event-{slug}`).',
    screenshotPath: '/docs/screenshots/studio-livekit.png',
    roles: ['free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    capabilities: [
      'Space JWT minting (`{ spaceId, channelSlug }`) verifying active `space-memberships`',
      'Paywalled Event JWT minting (`{ eventId }`) verifying confirmed `event-registrations` ticket (returns HTTP 402 for unpaid paid events, HTTP 403 for unregistered free events; hosts & portal managers bypass as `role: host`)',
      'Embedded `<EventLiveKitStage />` mounted on `/events/[slug]` for virtual & hybrid events',
      'Simulcast 720p/540p/180p `maintain-framerate`, `adaptiveStream`, `dynacast`, fullscreen toggle, and call-exit transcript archiving',
    ],
    manages: ['LiveKit JWT access tokens', 'Event ticket paywall verification', 'Room lifecycle webhooks', 'Call transcript archives'],
    events: [
      'POST /api/livekit/token verifies `space-memberships` OR confirmed `event-registrations` before minting a 2h JWT',
      'Leaving a Space call posts a summary + transcript snippet into the channel message log',
    ],
    logsTo: ['messages collection (call archive)', 'Server logs (livekit-webhook)'],
    endpoints: ['/api/livekit/token', '/api/livekit/webhook'],
    testSuites: ['tests/unit/livekit/event-paywall.test.ts', 'scripts/security-audit.mjs (401 unauthenticated probe)'],
    gaps: [
      'Server-side LiveKit STT transcription worker not yet deployed for automatic server-side captions',
    ],
  },

  // ── CONTENT ───────────────────────────────────────────────────────────────
  {
    id: 'content-pages',
    section: 'CONTENT',
    title: 'Pages & Site Menu Studio',
    route: '/dashboard/pages',
    status: 'live_verified',
    summary: 'Two-pane Page Tree Editor (3-zone drag-and-drop nesting, access badges, inline navLabel) paired with Derived Sections header menu ordering.',
    screenshotPath: '/docs/screenshots/content-pages.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      'Hierarchical page tree with drag-and-drop reordering & nesting',
      'Derived Sections panel: Pin/Hide/Order for Posts, Episodes, Shop, Events, Book, Donate, Discover + `maxInline`/`hideMore`',
      'Modular Payload CMS blocks (`GlobeAtlas`, `Archive`, `Transcript`, `UserPortals`, `MediaText`, `Content`, etc.)',
      'In-context Edit Mode bar (`EditableBlockChrome`) on live pages',
    ],
    manages: ['Pages collection', 'Header navigation order (`navOverrides`)', 'Page access levels (`public`, `authenticated`, `members`)'],
    events: ['Page save triggers ISR revalidation (`revalidatePage`)', 'Delete captures snapshot in Recycle Bin (`beforeDelete`)'],
    logsTo: ['Recycle Bin (SettingService)', 'Payload versions (`_pages_v`)'],
    endpoints: ['/api/page-tree-ops/*', '/api/provision-ops/*'],
    testSuites: ['tests/unit/utilities/pagesNav.test.ts', 'tests/unit/components/HeaderNav.test.ts', 'tests/unit/pages/pages.test.ts'],
    gaps: [],
  },
  {
    id: 'content-menu',
    section: 'CONTENT',
    title: 'Menu Editor',
    route: '/dashboard/menu',
    status: 'live_verified',
    summary: 'Dedicated navigation menu editor for customizing top-level header links, dropdowns, and footer links per portal.',
    screenshotPath: '/docs/screenshots/content-menu.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      'Direct editing of Header & Footer nav items',
      'LEO `manage_portal_ops` (`list_menu` / `update_menu`) programmatic control',
    ],
    manages: ['Header global / collection', 'Footer global / collection', 'navOverrides'],
    events: ['Menu save revalidates public brochure header & mobile menu'],
    logsTo: ['Header / Footer collections'],
    endpoints: ['/api/page-tree-ops/*'],
    testSuites: ['tests/unit/components/HeaderNav.test.ts', 'tests/unit/utilities/pagesNav.test.ts'],
    gaps: [],
  },
  {
    id: 'content-posts',
    section: 'CONTENT',
    title: 'Posts, Videos, Harvester & RAG',
    route: '/dashboard/posts',
    status: 'live_verified',
    summary: 'Unified editorial, YouTube video, and geo-archive collection storing durationSeconds, framed clip pointers (`videoMeta`), collapsible Transcripts, 3D Globe coordinates, and Daily Précis briefings.',
    screenshotPath: '/docs/screenshots/content-posts.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      'YouTube Channel Poller (`youtube-poll`, Daily) for creator channel mirroring + reciprocal chapter writeback',
      'Multi-Instance Daily Video Harvester (`video-harvester`, Daily): multiple named Daily Digests per portal/user (curated channels, YouTube Subscriptions picker, Liked `myRating=like`, or custom Queue playlist), 45m duration cap, Gemini Flash best-clip framing, optional Unlisted playlists, and Write-Back thumbnail overlays',
      'Automatic 16:9 R2 editorial cover-art generation on published non-video posts (`fillMetaFromContent.ts`) + `/api/harvester-ops/backfill-covers` (including Discovery Endeavors)',
      'LEO `manage_video_harvester` tool (`list_channels`, `add_channel`, `remove_channel`, `update_settings`, `run_now`)',
      'YouTube Studio 5-stage cockpit + 1-click **↻ Run Sync Now** directly on video posts & Admin sidebar (channel batch sync, thumbnail overlay + title push, transcript import, reciprocal description, digest, 20-lang SEO)',
      'Posts list view (`/dashboard/posts`) includes quick type filters (`All Types | Daily Digests / Précis | Videos | Articles`) — each Digest category maps directly to any card-view / Archive feed block',
      'First-class `durationSeconds` (`clip | segment | show | road-trip 3h+`) + `videoMeta.clips[]` surfaced in `PostCard` pills, `/api/archive-feed?length=...`, and 2-pane `YouTubeWatchPane`',
      'Geo-Archive sidebar (`geo.latitude/longitude/locationName/category`) auto-plotted on `GlobeAtlas` via `/api/geo-posts` with Time & Location filters',
      'Automatic Postgres RAG chunking (`post_transcript_chunks` with `tsvector` GIN + `pgvector` HNSW + `chunk_kind` + `duration_seconds`)',
    ],
    manages: ['Posts collection', 'Categories', 'post_transcript_chunks RAG index', 'Tenant VideoHarvester config (SettingService)', 'Unlisted YouTube Playlists'],
    events: [
      'afterChange defers `indexPostTranscripts` into `post_transcript_chunks` (transcripts + `clip_summary` + `precis` chunks)',
      'afterDelete purges RAG chunks & captures Recycle Bin snapshot',
      'Daily `video-harvester` posts 1 Daily Précis card to `#uap-wire` and 1 Audit Receipt to `#harvester-log`',
    ],
    logsTo: ['post_transcript_chunks', 'Spaces #harvester-log', 'Spaces #uap-wire', 'Recycle Bin', 'AI Bus #scheduler'],
    endpoints: [
      '/api/archive-feed',
      '/api/geo-posts',
      '/api/youtube/poll',
      '/api/harvester-ops/config',
      '/api/harvester-ops/ai-filter',
      '/api/harvester-ops/run',
      '/api/harvester-ops/cron',
    ],
    testSuites: ['tests/unit/youtube/video-harvester.test.ts', 'tests/unit/youtube/thumbnailEnhancer.test.ts'],
    gaps: [
      'Automated Daily Supercut video rendering & YouTube upload pipeline (from Daily Précis EDL) is planned for Phase 2',
      'Clearwater Step 2 private-video OAuth import (`access: members`) and MLB Phase 2 261-place geo backfill still in queue',
    ],
  },
  {
    id: 'content-media',
    section: 'CONTENT',
    title: 'Media Library & Budget Shield',
    route: '/dashboard/media',
    status: 'live_verified',
    summary: 'Google Photos-style infinite Media Browser with lightbox, permanent R2 image rotation, multi-channel MediaPicker (#photos/#receipts/#screenshots), maximal verbatim OCR, Per-Plan Storage/AI Vision meters, Snap & Sync auto-router, and Photoblog Compiler.',
    screenshotPath: '/docs/screenshots/content-media.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      'Infinite scroll grid + Prev/Next lightbox + permanent R2 image rotation via sharp (`POST /api/media-ops/rotate`)',
      'Multi-channel `MediaPicker` with `#photos`, `#receipts`, and `#screenshots` channel tabs',
      'Maximal verbatim OCR text extraction across Gemini Vision, Claude Vision, `media-auto-route`, and LEO `analyze_image` (full line-item transcription + structured vendor/subtotal/tax/payment/ref#/address/phone fields)',
      'Media Budget Shield: per-plan storage (100MB/5GB/25GB/100GB), max file size, monthly AI Vision scans (5/300/1500/5000), and `AI_VISION_GLOBAL_DAILY_CAP` circuit breaker',
      'Gemini Flash photo/receipt/screenshot auto-router (`#photos` / `#receipts` / `#screenshots`) synced from Nimue mobile Snap & Sync',
      '1-tap Photoblog Compiler (`POST /api/media-ops/compile-photoblog` & LEO `compile_photoblog`)',
    ],
    manages: ['Media collection (Cloudflare R2)', 'Per-plan storage & AI Vision quotas', 'Verbatim OCR & structured receipt metadata'],
    events: [
      'Uploads enforce plan storage & max-file limits (`mediaQuotas.ts`, HTTP 402/429 on cap)',
      'Auto-route classifies receipts, fuel pumps, odometers, docs, screenshots & photos via Gemini Flash into `#receipts` / `#screenshots` / `#photos` with full verbatim OCR',
      'Compile Photoblog creates a draft gallery Post from daily photos',
    ],
    logsTo: ['Media collection', 'SettingService AI Vision usage ledger', 'Spaces #photos / #receipts / #screenshots'],
    endpoints: ['/api/media-ops/usage', '/api/media-ops/auto-route', '/api/media-ops/compile-photoblog', '/api/media-ops/rotate'],
    testSuites: ['tests/unit/utilities/mediaQuotas.test.ts'],
    gaps: [],
  },
  {
    id: 'content-comments',
    section: 'CONTENT',
    title: 'Comments Moderation',
    route: '/dashboard/admin/comments',
    status: 'live_verified',
    summary: 'Moderation queue for public and member comments across Posts and Pages.',
    screenshotPath: '/docs/screenshots/content-comments.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: ['Approve, reject, or delete visitor comments per tenant'],
    manages: ['Comments collection'],
    events: ['Comment approval updates public Post/Page comment threads'],
    logsTo: ['Comments collection'],
    endpoints: ['/api/comments'],
    testSuites: ['scripts/security-audit.mjs'],
    gaps: [],
  },
  {
    id: 'content-kdp',
    section: 'CONTENT',
    title: 'Book Studio (KDP)',
    route: '/dashboard/kdp-studio',
    status: 'partial_gap',
    summary: 'Self-contained KDP & Coloring Book Studio with Gemini Book Architect, B&W line-art generation, binary PDF 1.4 export (interior + full-wrap cover), and 1-click store publishing.',
    screenshotPath: '/docs/screenshots/content-kdp.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      '4 niche presets + exact KDP paperback spine/bleed math (`0.002252"` white paper + `0.125"` bleed)',
      'Gemini Flash LEO Book Architect page planner + R2 line-art image generator',
      'Zero-dependency binary PDF 1.4 assembler via sharp + 1-click digital storefront Product publish',
    ],
    manages: ['KDP book projects (SettingService)', 'Interior & full-wrap cover PDFs', 'Digital storefront Products'],
    events: ['Generates KDP spine/bleed math & printable PDFs', 'Publishes digital download Products'],
    logsTo: ['SettingService (KdpStudio)', 'Products collection'],
    endpoints: ['/api/kdp-ops/projects', '/api/kdp-ops/plan', '/api/kdp-ops/generate-page', '/api/kdp-ops/export-pdf', '/api/kdp-ops/publish-product'],
    testSuites: ['tests/unit/kdp/kdpStudio.test.ts', 'scripts/security-audit.mjs'],
    gaps: [
      'Needs opt-in `tenant.features.kdpStudio` toggle so portals that do not use KDP stay uncluttered',
      'Phase 2 items pending: batch "Generate All Pages" background queue, drag-and-drop page reorder, 4-thumbnail back-cover mosaic, and auto-attaching downloadable PDF to paid digital orders',
    ],
  },
  {
    id: 'content-chronicle',
    section: 'CONTENT',
    title: 'Chronicle Studio',
    route: '/dashboard/chronicle',
    status: 'wired_untested',
    summary: 'Additive Time+Geo Fact Ledger ("The Chronicler") that compiles multi-video transcripts into structured timelines, memoirs, and BookViewer chapters.',
    screenshotPath: '/docs/screenshots/content-chronicle.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      'Additive `(tenantId, timeKey, geoOrEntitySlug)` fact ledger with immutable `[postId, startSec, quote]` provenance',
      'Resumable `chronicler-batch` cron job (paused by default in `/dashboard/admin/jobs`)',
    ],
    manages: ['Chronicle jobs & fact ledgers (SettingService)', 'Generated BookViewer / Post outputs'],
    events: ['`chronicler-batch` processes transcript chunks via Gemini Flash'],
    logsTo: ['SettingService', 'AI Bus #scheduler'],
    endpoints: ['/api/provision-ops/chronicle/cron-tick'],
    testSuites: ['scripts/security-audit.mjs'],
    gaps: ['Intentionally tabled/paused until ready to spend ~$1–$4 in Gemini API credits on full-corpus runs'],
  },
  {
    id: 'content-recycle-bin',
    section: 'CONTENT',
    title: 'Recycle Bin ("Healing Wand")',
    route: '/dashboard/recycle-bin',
    status: 'live_verified',
    summary: 'Collision-safe 1-click restore for soft-captured deleted Pages, Posts, Products, and Spaces.',
    screenshotPath: '/docs/screenshots/ops-recycle-bin.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: ['Automatic `beforeDelete` snapshot capture across Pages, Posts, Products, Spaces', '1-click collision-safe slug restore + LEO `manage_recycle_bin` tool'],
    manages: ['Deleted document snapshots (SettingService)'],
    events: ['`beforeDelete` hook archives snapshot; Restore recreates document via Payload Local API'],
    logsTo: ['SettingService (RecycleBin)'],
    endpoints: ['/api/recycle-bin-ops/*'],
    testSuites: [
      'tests/unit/utilities/leoOqtaneTools.test.ts',
      'tests/unit/utilities/clientDirectives.test.ts',
      'tests/unit/utilities/constitutional-prompt.test.ts',
      'scripts/security-audit.mjs',
    ],
    gaps: [],
  },

  // ── MONETIZE ──────────────────────────────────────────────────────────────
  {
    id: 'monetize-memberships',
    section: 'MONETIZE',
    title: 'Memberships & Tiers',
    route: '/dashboard/memberships',
    status: 'partial_gap',
    summary: 'Patreon-style recurring membership tiers, member access gates (`JoinToUnlockModal`), and Dual-Rail Square/PayPal checkout with automatic `app_fee_money` platform fee splits.',
    screenshotPath: '/docs/screenshots/monetize-memberships.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      'Recurring tier creation & management unlocked at the $10/mo Creator plan',
      'Patreon-style `JoinToUnlockModal` intercepting locked Posts/Videos with open-redirect-guarded `returnPath`',
      'Dual-Rail Square (cards/Apple Pay/Google Pay) + PayPal/Venmo hosted checkout + RevenueCat Google Play / Apple IAP webhook (`/api/payment-ops/iap-webhook`)',
    ],
    manages: ['Membership tiers', 'Active member subscriptions', 'Gated content unlock standing'],
    events: [
      'Checkout creates hosted Square/PayPal link with `PLAN_FEE_BPS` (`400/150/0 bps`, capped at $9.99)',
      'Webhook fulfills membership & redirects user straight back to gated post/video',
    ],
    logsTo: ['Payment audit ledger (SettingService)', 'Orders / Subscriptions'],
    endpoints: ['/api/payment-ops/*', '/api/payment-ops/iap-webhook', '/api/membership-ops/checkout'],
    testSuites: ['scripts/test-payments-sandbox.mjs (24/24)', 'tests/unit/payments/event-ticket-pod.test.ts'],
    gaps: [
      'Priority 1 circle-back needed: end-to-end production-mode (non-sandbox) Square & PayPal audit + multi-tenant Square OAuth live walkthrough',
      'Google Play Subscriptions creation ready once `v1.2.92` release AAB is uploaded to Play Console',
    ],
  },
  {
    id: 'monetize-shop-pod',
    section: 'MONETIZE',
    title: 'Shop, Products & Print Shop (POD)',
    route: '/dashboard/products',
    status: 'wired_untested',
    summary: 'Creator storefront catalog, Orders management (`/dashboard/orders`), and Model A creator-owned Print-on-Demand integration for Printful (OAuth 2.0 + Private Token) and Printify.',
    screenshotPath: '/docs/screenshots/monetize-shop.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      'Products & Orders catalog management (physical, digital, and POD merchandise)',
      'Model A creator-owned POD credentials encrypted per tenant in `SettingService` (zero DB migrations)',
      'Printful v2 adapter: OAuth 2.0 `redirect_url`, Private API Token, `/v2/stores`, `/store/products`, `/v2/mockup-tasks`, `/shipping/rates`, `/orders`, `/webhooks`',
      'Printify adapter: shop listing, product sync, and order dispatch payload builder',
      'Automatic fulfillment bridge (`podAdapter.ts`): assembles `VendorPackage` on paid checkout and promotes paid order items to `in_production`',
    ],
    manages: ['Products collection', 'Orders collection', 'Encrypted Printful/Printify credentials (SettingService)'],
    events: [
      'Paid order webhook invokes `fulfillVerifiedPayment` → `podAdapter` → Printful v2 / Printify order dispatch',
      'POD shipping/tracking webhooks update order fulfillment status',
    ],
    logsTo: ['Orders collection', 'SettingService POD fulfillment logs'],
    endpoints: ['/api/payment-ops/checkout', '/api/payment-ops/confirm', '/api/fulfillment/pod/*'],
    testSuites: ['tests/unit/payments/event-ticket-pod.test.ts (16/16)'],
    gaps: [
      'WIRED BUT NOT YET LIVE-TESTED WITH API KEYS: Printful & Printify adapters are built and unit-tested, but have NOT yet been exercised end-to-end against live Printful/Printify API keys or real webhook callbacks',
      'Railway env vars `PRINTFUL_CLIENT_ID` and `PRINTFUL_CLIENT_SECRET` still need to be added to enable 1-click Printful OAuth alongside Private API Tokens',
      'Shipping rate calculation at `/checkout` needs live verification with real Printful/Printify SKUs',
    ],
  },
  {
    id: 'monetize-events',
    section: 'MONETIZE',
    title: 'Events & Paid Ticketing',
    route: '/dashboard/events',
    status: 'partial_gap',
    summary: 'In-person and virtual event management with Square/PayPal paid ticketing (`POST /api/event-ops/checkout`), attendee rosters (`EventRegistrations`), and automatic post-event completion.',
    screenshotPath: '/docs/screenshots/monetize-events.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      'Create/schedule events with free RSVP or paid ticket tiers on `/events/[slug]`',
      'Paid ticket checkout via `POST /api/event-ops/checkout` with automatic platform fee deduction and `?payment=success&ref=...` confirmation',
      'Ticket-gated LiveKit virtual stage (`<EventLiveKitStage />` → `POST /api/livekit/token` verifying confirmed `EventRegistration`)',
      'Idempotent `EventRegistrations` fulfillment in `fulfillment.ts`',
      'Automated `events-complete` cron transitioning past events to completed',
    ],
    manages: ['Events collection', 'EventRegistrations collection', 'Ticket checkout intents', 'Virtual LiveKit stage access'],
    events: [
      '`POST /api/event-ops/checkout` creates hosted Square/PayPal checkout intent (`kind: event_ticket`)',
      'Payment verification creates/confirms `EventRegistrations` row, unlocking `<EventLiveKitStage />`',
      '`events-complete` cron runs hourly to close elapsed events',
    ],
    logsTo: ['EventRegistrations collection', 'Payment audit ledger', 'AI Bus #scheduler'],
    endpoints: ['/api/event-ops/checkout', '/api/event-ops/complete', '/api/livekit/token'],
    testSuites: ['tests/unit/payments/event-ticket-pod.test.ts', 'tests/unit/livekit/event-paywall.test.ts'],
    gaps: [
      'Automated event reminder emails (24h / 1h before start) and `.ics` calendar attachment on ticket confirmation are not yet wired',
    ],
  },
  {
    id: 'monetize-bookings',
    section: 'MONETIZE',
    title: 'Bookings, Services & Availability',
    route: '/dashboard/admin/bookings',
    status: 'partial_gap',
    summary: 'Unified 1-on-1 scheduling workspace consolidating Bookings (`/dashboard/admin/bookings`), Appointments (`/dashboard/appointments`), Availability (`/dashboard/availability`), and Services (`/dashboard/services`).',
    screenshotPath: '/docs/screenshots/monetize-bookings.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      'Service catalog with duration & pricing (`/dashboard/services`)',
      'Weekly working-hours & blackout availability editor (`POST /api/booking-ops/set-hours`)',
      'Public slot discovery (`GET /api/booking-ops/public-slots` & `available-slots`) powering `/book`',
      'Paid booking checkout (`POST /api/booking-ops/checkout` + `confirm`) with $9.99 max platform fee cap (`MAX_PLATFORM_FEE_CENTS = 999`)',
      'Work-session tracking (`POST /api/booking-ops/work-session`) and Google Calendar OAuth integration',
    ],
    manages: ['Services', 'Availability schedules', 'Bookings / Appointments'],
    events: [
      'Client books slot on `/book` → hosted Square/PayPal deposit/payment → `booking-confirm` locks slot',
      'Optional Google Calendar sync when tenant Google Calendar OAuth is connected',
    ],
    logsTo: ['Bookings collection', 'Payment audit ledger'],
    endpoints: [
      '/api/booking-ops/available-slots',
      '/api/booking-ops/public-slots',
      '/api/booking-ops/set-hours',
      '/api/booking-ops/checkout',
      '/api/booking-ops/confirm',
      '/api/booking-ops/work-session',
    ],
    testSuites: ['scripts/test-payments-sandbox.mjs'],
    gaps: [
      'No dedicated unit test suite yet for `booking-available-slots` / `booking-checkout` / `booking-confirm` (currently only covered by sandbox sweep)',
      'Two-way Google Calendar conflict blocking (preventing double-bookings from external personal calendar events) needs live verification post-OAuth approval',
      'Optional auto-generated LiveKit 1-on-1 video room link on confirmed virtual bookings not yet wired',
    ],
  },

  // ── AUDIENCE ──────────────────────────────────────────────────────────────
  {
    id: 'audience-team',
    section: 'AUDIENCE',
    title: 'Members & Team',
    route: '/dashboard/admin/team',
    status: 'live_verified',
    summary: 'Tenant member directory, role assignment (`tenant_admin`, `tenant_manager`, `member`), team invitations (`/dashboard/admin/invitations`), and privacy-safe Angel OS member search + 1-tap Circle add.',
    screenshotPath: '/docs/screenshots/audience-team.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      'Invite team members by email, promote/demote tenant roles, and revoke memberships',
      'Privacy-safe Angel OS member directory search & 1-tap Circle add (`/api/circle-ops/*`) without exposing private email addresses',
    ],
    manages: ['TenantMemberships collection', 'Invitations', 'Circle memberships'],
    events: [
      'Invitation sends onboarding email with tenant-scoped join link',
      '1-tap Circle add links opted-in Angel OS members directly into your Circle',
    ],
    logsTo: ['TenantMemberships collection', 'Users collection'],
    endpoints: ['/api/tenant-memberships', '/api/circle-ops/*'],
    testSuites: ['scripts/security-audit.mjs'],
    gaps: [],
  },
  {
    id: 'audience-contacts',
    section: 'AUDIENCE',
    title: 'CRM Contacts & Drip Sequences',
    route: '/dashboard/admin/contacts',
    status: 'live_verified',
    summary: 'Tenant CRM contact database paired with warmup-paced automated email drip sequences (`/dashboard/admin/sequences`, 40 emails/day cap).',
    screenshotPath: '/docs/screenshots/audience-contacts.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      'Tagged contact management (`source`, `tags`, subscription status)',
      'Multi-step Drip Sequences (`/dashboard/admin/sequences`) with pause-safe 40 emails/day warmup pacing & automatic Beta Drip conversion tracker (`trackBetaConversion.ts`)',
      'Branded `angelOsEmailLayout` + 1-click `/unsubscribe/[token]` compliance',
    ],
    manages: ['Contacts collection', 'Sequence enrollments', 'Beta Drip conversion attribution'],
    events: [
      '`sequence-tick` cron (every 15m) dispatches due drip steps respecting daily warmup cap',
      'New user signups automatically attribute Beta Drip conversions in the Sequences Console',
    ],
    logsTo: ['Contacts collection', 'AI Bus #scheduler'],
    endpoints: ['/api/sequence-ops/tick', '/api/sequence-admin-ops/*', '/api/provision-ops/stage-sprint-g'],
    testSuites: ['scripts/security-audit.mjs'],
    gaps: ['Sprint G 498-contact beta drip staged and ready for launch once Play Store release is live'],
  },
  {
    id: 'audience-traffic',
    section: 'AUDIENCE',
    title: 'Traffic & Site Log',
    route: '/dashboard/admin/site-log',
    status: 'live_verified',
    summary: 'Cloudflare-style tenant traffic analytics with Recharts visualizations over compacted `site_visits` data.',
    screenshotPath: '/docs/screenshots/audience-traffic.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: ['Daily/hourly pageview & top-route charts', 'Automated bot/aged visit pruning via `log-consolidate`'],
    manages: ['`site_visits` analytics table'],
    events: ['`log-consolidate` cron runs daily at 03:30 UTC to roll up and prune aged rows'],
    logsTo: ['site_visits table', 'AI Bus #scheduler'],
    endpoints: ['/api/log-ops/consolidate'],
    testSuites: ['scripts/security-audit.mjs'],
    gaps: [],
  },

  // ── SUPPORT ───────────────────────────────────────────────────────────────
  {
    id: 'support-incidents',
    section: 'SUPPORT',
    title: 'Support & Incident Queue',
    route: '/dashboard/support',
    status: 'live_verified',
    summary: 'ServiceNow-lite Incident Ticketing (`INC-0000XX`) with user self-service tracking and staff-gated resolution queue (`/dashboard/tickets`).',
    screenshotPath: '/docs/screenshots/support-incidents.png',
    roles: ['free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    capabilities: [
      'All authenticated users submit & track personal `INC-` incidents (`internalNotes` stripped by API)',
      'Portal managers get `/dashboard/tickets` KPI strip, search/filters, Assignee, Resolution, and staff-only `internalNotes`',
    ],
    manages: ['Tickets collection', 'Assignees', 'Resolutions', 'Staff-only internalNotes'],
    events: ['Ticket create/update persists status transitions and notifies requester'],
    logsTo: ['Tickets collection'],
    endpoints: ['/api/tickets-ops/mine', '/api/tickets-ops/update'],
    testSuites: ['tests/unit/endpoints/tickets-ops.test.ts', 'scripts/security-audit.mjs'],
    gaps: [],
  },

  // ── SETTINGS ──────────────────────────────────────────────────────────────
  {
    id: 'settings-hub',
    section: 'SETTINGS',
    title: '6-Tab Settings Hub',
    route: '/dashboard/admin/settings',
    status: 'partial_gap',
    summary: 'Unified portal configuration: Branding & General, Domain & Menu (Cloudflare for SaaS), Payments & Payouts (Square/PayPal), LEO & Integrations (YouTube/Calendar/POD), Plan & Billing, and Advanced (Sovereign OAuth 2.1 MCP & Airlock).',
    screenshotPath: '/docs/screenshots/settings-hub.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      'Branding & General: unified Tenant + Endeavor identity (logo, tagline, cover)',
      'Domain & Menu: Cloudflare for SaaS automated Custom Hostnames + DNS/SSL verification badges',
      'Payments & Payouts: Square OAuth + PayPal/Venmo credentials + platform fee readout',
      'LEO & Integrations: Google Calendar + YouTube OAuth (`youtube.force-ssl`) per tenant + Daily Video Harvester & AI Filter Builder panel + Printful/Printify POD panel',
      'Plan & Billing: Starter ($0/5%) · Creator ($10/4%) · Pro ($29/1.5%) · Studio ($79/0%)',
      'Advanced: Sovereign OAuth 2.1 Remote MCP, Portal API Keys (`aos_live_...`), Constitutional Airlock approvals & 1-click revoke',
    ],
    manages: [
      'Tenant branding & Endeavor',
      'Custom domain bindings',
      'Encrypted Square/PayPal/YouTube/POD/MCP secrets (SettingService)',
      'Portal Plan tier',
    ],
    events: [
      'Domain verify calls Cloudflare SaaS API & caches SSL status',
      'YouTube OAuth stores encrypted refresh token per tenant (`YouTubeOAuth / channel`)',
      'Plan upgrade updates `Tenants.portalPlan` and recalculates `PLAN_FEE_BPS`',
    ],
    logsTo: ['SettingService (encrypted secrets)', 'External-agent MCP audit feed'],
    endpoints: [
      '/api/domain-ops/bindings',
      '/api/payment-ops/setup',
      '/api/auth/google',
      '/api/harvester-ops/config',
      '/api/fulfillment/pod/*',
      '/api/mcp-key-ops/*',
    ],
    testSuites: ['tests/unit/domains/cloudflareSaaS.test.ts', 'scripts/security-audit.mjs'],
    gaps: [
      'Add `CLOUDFLARE_ZONE_ID` + `CLOUDFLARE_API_TOKEN` in Railway `Core` to activate live edge SSL provisioning for custom domains',
    ],
  },
  {
    id: 'settings-permissions-blueprints',
    section: 'SETTINGS',
    title: 'Permissions, Blueprints & Redirects',
    route: '/dashboard/admin/permissions',
    status: 'live_verified',
    summary: 'Visual 3-state (`Inherit / Allow / Deny`) Role × Permission matrix, Site Blueprint cloner (`/dashboard/admin/templates`), and 301 URL Redirects manager (`/dashboard/admin/redirects`).',
    screenshotPath: '/docs/screenshots/ops-permissions.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      '3-state Role × Permission grid backed by Postgres `permissions` table',
      'Export/clone portal page trees, blocks, Spaces channels, connectors, and cron schedules',
      'Multi-tenant 301 URL Redirects manager',
    ],
    manages: ['`permissions` table', 'Redirects collection', 'Site Blueprints / Suitcases'],
    events: ['Permission updates evaluate live in `PermissionService`'],
    logsTo: ['permissions table', 'Redirects collection'],
    endpoints: ['/api/permissions-ops/*', '/api/redirects-ops/*', '/api/template-ops/*'],
    testSuites: ['scripts/security-audit.mjs'],
    gaps: [],
  },

  // ── ACCOUNT ───────────────────────────────────────────────────────────────
  {
    id: 'account-profile',
    section: 'ACCOUNT',
    title: 'Profile, My Orders & Shipping Addresses',
    route: '/dashboard/account',
    status: 'live_verified',
    summary: 'Personal user settings (`/dashboard/account`), purchase history (`/dashboard/my-orders`), shipping addresses (`/dashboard/account/addresses`), and `/dashboard/learn`.',
    screenshotPath: '/docs/screenshots/account-profile.png',
    roles: ['free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    capabilities: ['Self-service profile updates', 'Order receipt tracking', 'Saved shipping addresses'],
    manages: ['User profile', 'Personal shipping addresses', 'User order history'],
    events: ['Profile updates persist to Users collection'],
    logsTo: ['Users collection'],
    endpoints: ['/api/users/me'],
    testSuites: ['scripts/security-audit.mjs'],
    gaps: [],
  },

  // ── BROCHURE SITE ─────────────────────────────────────────────────────────
  {
    id: 'brochure-home-atlas',
    section: 'BROCHURE',
    title: 'Portal Home, Daily Précis & 3D Globe Atlas',
    route: '/',
    status: 'live_verified',
    summary: 'Public portal home page combining above-the-fold Daily Précis briefings, 3D Spy-Satellite Globe Atlas (`globeAtlas`), and Patreon-style creator storefronts.',
    screenshotPath: '/docs/screenshots/brochure-home.png',
    roles: ['guest', 'free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    capabilities: [
      'Above-the-fold `DailyPrecisBanner` with direct `/posts/[slug]?t=...` clip jump pills',
      'Interactive 3D Globe Atlas (`old_world`, `uap`, `nde`) pulling live tenant pins via `/api/geo-posts` with Time Window (`24h/7d/30d/2020s/Historic`) & Location filters + `?t=` Watch Pane links',
      'Flagship `spacesangels.com` creator storefront, Earnings & Fee Calculator, and Archetype switcher',
    ],
    manages: ['Published Home Page layout blocks', 'Live `/api/geo-posts` pins', 'Daily Précis banner'],
    events: ['Public visits log lightweight analytics (`site_visits`)', 'Globe fetches live tenant pins dynamically'],
    logsTo: ['site_visits'],
    endpoints: ['/api/geo-posts', '/api/archive-feed'],
    testSuites: ['tests/unit/pages/pages.test.ts', 'tests/unit/youtube/video-harvester.test.ts'],
    gaps: [],
  },
  {
    id: 'brochure-watch-pane',
    section: 'BROCHURE',
    title: 'Video Post Watch Pane & Clip Index',
    route: '/posts',
    status: 'live_verified',
    summary: 'YouTube-esque 2-pane theater player with in-place `seekTo()`, framed Best Part jump button, indexed TikTok/clip pointers, duration/Road Trip pills, and searchable transcript.',
    screenshotPath: '/docs/screenshots/brochure-watch-pane.png',
    roles: ['guest', 'free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    capabilities: [
      'Bottom-right duration pills (`04:12`, `3:14:22`), `Road Trip · 3h+` badge, and `N Clips` pill on PostCard',
      'Sticky 16:9 `youtube-nocookie.com` player with in-place `seekTo()` from Clips & Transcript rails + `?t=` URL sync',
      'Patreon-style `MembersOnlyGate` / `JoinToUnlockModal` for gated posts',
    ],
    manages: ['Public & members-only Post rendering', 'URL `?t=<seconds>` deep links'],
    events: ['Clicking clip pointers seeks player via YouTube IFrame postMessage & syncs `?t=` URL param'],
    logsTo: ['site_visits'],
    endpoints: ['/api/archive-feed'],
    testSuites: ['tests/unit/youtube/video-harvester.test.ts'],
    gaps: ['Add interactive Length Filter chips (`All · Clips · Shows · Road Trips 3h+`) directly into `ArchiveBlock` UI (API `?length=` filter is already live)'],
  },
  {
    id: 'brochure-public-spaces',
    section: 'BROCHURE',
    title: 'Public Spaces Preview (/spaces)',
    route: '/spaces',
    status: 'live_verified',
    summary: 'Circle/Skool-style public preview of open community channels (`#welcome`, `#announcements`, `#general`, `#uap-wire`), locked member rooms, and "Ask LEO — Community Greeter".',
    screenshotPath: '/docs/screenshots/brochure-spaces.png',
    roles: ['guest', 'free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    capabilities: [
      'Authenticated users redirect straight to `/dashboard/spaces`',
      'Anonymous visitors preview open channels, inline YouTube embeds, and 1-click Join gates',
    ],
    manages: ['Public preview channel rendering'],
    events: ['Anonymous LEO greeter queries `search_geo_archive` with ANONYMOUS standing'],
    logsTo: ['site_visits'],
    endpoints: ['/api/geo-posts'],
    testSuites: ['scripts/security-audit.mjs'],
    gaps: [],
  },
  {
    id: 'brochure-start',
    section: 'BROCHURE',
    title: '60-Second Portal Provisioner (/start)',
    route: '/start',
    status: 'live_verified',
    summary: 'Public creator onboarding wizard: paste a YouTube @handle/URL to auto-fill branding, mirror 6 recent videos, reserve `handle.spacesangels.com`, and launch.',
    screenshotPath: '/docs/screenshots/brochure-start.png',
    roles: ['guest', 'free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    capabilities: [
      'Zero-API-key YouTube channel resolver (`/api/portal-ops/youtube-preview`) with handle availability check',
      'Archetype-adaptive onboarding (`?archetype=creator|coach|business|ministry|agency`)',
      '3-Step Launch Checklist (Review Site → Connect Square/PayPal → Launch $10/mo Creator)',
    ],
    manages: ['Self-serve Tenant provisioning', 'Initial Spaces & youtube_channel Connector'],
    events: ['`POST /api/portal-ops/self-provision` creates Tenant, default Spaces, and mirrors 6 public videos'],
    logsTo: ['Tenants collection', 'Spaces collection', 'Connectors collection'],
    endpoints: ['/api/portal-ops/youtube-preview', '/api/portal-ops/self-provision'],
    testSuites: ['tests/unit/pages/pages.test.ts'],
    gaps: [],
  },

  // ── NIMUE MOBILE COMPANION (C:\Dev\nimue) ────────────────────────────────
  {
    id: 'nimue-home-switchboard',
    section: 'NIMUE',
    title: 'Nimue Home & SQLite Switchboard',
    route: '/',
    status: 'live_verified',
    summary: 'Data-driven Microsoft Access/ADHB-style LCARS Switchboard (`v1.2.92`, MIT licensed) backed by native SQLite (`switchboard_items`) with Full/Half width tiles, Bible Reader 2.0, pinned favorite channels, Pattern 1 LEO `clientDirectives[]` execution, and Live Settings Editor (`/settings`).',
    screenshotPath: '/docs/screenshots/nimue-home.png',
    roles: ['free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    capabilities: [
      'SQLite-backed `switchboard_items` (`home`, `settings`, `hidden`) with live reorder, Full (100%) vs Half (50%) width toggle, and custom shortcut pins in `/settings`',
      '1-tap `📖 BIBLE READER` (`/works/read?soul=kjv`) + `⌂ HOME` on Settings + `PortalRibbon` (`‹ UP`, `⌂ HOME`, Android Back, Online Presence `● N`)',
      '1-tap **☆ / ★ Pin Channel to Home** right from any Spaces chat header (`chat/page.tsx`)',
      'Executes Pattern 1 server-emitted `clientDirectives[]` directly from the LEO SSE stream',
    ],
    manages: ['Local SQLite `switchboard_items` table', 'Pinned favorite channel shortcuts', 'Active enterprise binding'],
    events: ['Switchboard edits persist to Capacitor SQLite + IndexedDB/localStorage fallback'],
    logsTo: ['Local SQLite (`nimue_switchboard`)'],
    endpoints: ['/api/health', '/api/users/me'],
    testSuites: ['nimue: npx tsc --noEmit (0 errors)'],
    gaps: ['Publish `/dashboard/learn` App Map as a native Angel OS `Work` so it can be read offline inside Nimue’s Works Viewer (planned when quota refreshes)'],
  },
  {
    id: 'nimue-portals-posts',
    section: 'NIMUE',
    title: 'Nimue Circle, My Portals, Swipe Posts & Media',
    route: '/portals',
    status: 'live_verified',
    summary: 'Unified Circle portal switcher with privacy-safe Angel OS member search & 1-tap add (`v1.2.92`), 1-tap Portal Discovery Card (`/portals`), swipe left/right Posts & YouTube Viewer (`/posts` & `/posts/view`), and multi-channel Media Gallery (`/media`) with R2 rotate.',
    screenshotPath: '/docs/screenshots/nimue-portals.png',
    roles: ['free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    capabilities: [
      'Unified Circle Portal Switcher + privacy-safe Angel OS member directory search & 1-tap Circle add (`v1.2.92`)',
      'My Portals Discovery Card: tapping a portal activates it immediately with 1-tap `ENTER #GENERAL CHAT →`, `POSTS & VIDEOS`, and `ALL CHANNELS`',
      'Posts & Videos Viewer: category filter chips, Newest/Oldest sort, duration pills (`▶ 04:12`), editorial cover fallback, and **Swipe Left/Right (`‹ PREV` / `NEXT ›`)** in `/posts/view`',
      'Multi-channel Media Chooser (`#photos`, `#receipts`, `#screenshots`), paginated gallery with `HIDE YT` filter, and permanent R2 Rotate (`-90°`/`+90°`) in message Lightbox (`v1.2.91`)',
    ],
    manages: ['Active portal selection', 'Circle memberships', 'Filtered post swipe navigation queue (`sessionStorage`)'],
    events: ['Portal switch updates `currentEnterprise` without re-login across Angel OS subdomains'],
    logsTo: ['localStorage / sessionStorage'],
    endpoints: ['/api/posts', '/api/categories', '/api/media', '/api/media-ops/rotate', '/api/circle-ops/*'],
    testSuites: ['nimue: npx tsc --noEmit (0 errors)'],
    gaps: [],
  },
  {
    id: 'nimue-camera-billing',
    section: 'NIMUE',
    title: 'Nimue Snap & Sync, Camera Plugin & Play Billing',
    route: '/camera-sync',
    status: 'wired_untested',
    summary: 'Native Android `CameraSyncPlugin.java` photo & screenshot scanner/downscaler routing into `#photos`/`#receipts`/`#screenshots` with in-flight dedupe, 45s auto-polling, Sync Date Cutoff picker, 1-tap Photoblog draft, store-compliant Plan & Usage Meter, and RevenueCat Google Play Billing (`v1.2.92`, `versionCode 104`).',
    screenshotPath: '/docs/screenshots/nimue-camera-sync.png',
    roles: ['free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    capabilities: [
      'Native Android `CameraSyncPlugin.java` MediaStore scanner (Camera + `DCIM/Screenshots` + `Pictures/Screenshots`) → `/api/media-ops/auto-route` (`#photos` / `#receipts` / `#screenshots`) with in-flight mutex, filename dedupe, 45s auto-polling, Sync Date Cutoff picker & 1-tap `Draft Today’s Photoblog`',
      'Store-compliant Plan & Usage Meter backed by `GET /api/media-ops/usage` (zero external checkout links in binary)',
      '`@revenuecat/purchases-capacitor@11.3.3` + `com.android.vending.BILLING` + verified Android App Links (`/.well-known/assetlinks.json`)',
    ],
    manages: ['Device camera roll & screenshots sync state', 'Google Play / Apple IAP entitlements via RevenueCat'],
    events: ['RevenueCat webhook (`POST /api/payment-ops/iap-webhook`) cross-unlocks web Memberships'],
    logsTo: ['Spaces #photos / #receipts / #screenshots', 'SettingService Media Budget Shield'],
    endpoints: ['/api/media-ops/usage', '/api/media-ops/auto-route', '/api/media-ops/compile-photoblog', '/api/payment-ops/iap-webhook'],
    testSuites: ['nimue: pnpm typecheck & assembleDebug (v1.2.92 / 104 verified on Kenneth’s S23)'],
    gaps: [
      'Build & upload signed `app-release.aab` (`v1.2.92`, `versionCode 104`) to Google Play Console and create the 3 Play Subscriptions',
    ],
  },

  // ── AUTOMATIONS & PLATFORM OPS ────────────────────────────────────────────
  {
    id: 'ops-jobs',
    section: 'PLATFORM_OPS',
    title: 'Scheduled Jobs & Scoped Automations',
    route: '/dashboard/admin/jobs',
    status: 'live_verified',
    summary: 'Located under **SETTINGS → Scheduled Jobs** (above Platform Ops). Role-scoped cron control plane (`Portal`, `Personal`, and `Platform` scopes) with inline **⚙ Configure** drawer (`sequence-tick`, `youtube-poll` with AI title + thumbnail overlay write-back, `spaces-digest`, and multi-instance `<VideoHarvesterPanel />` Daily Digests with Liked/Queue sources).',
    screenshotPath: '/docs/screenshots/ops-jobs.png',
    roles: ['tenant_admin', 'super_admin'],
    capabilities: [
      'Processor Pattern (`+ Add Automation` / Delete): spin up unlimited named `Daily Digest`, `Liked Videos & Queue Digest`, or `YouTube Channel Feed` instances as first-class scheduled rows with their own cadence, Run Now, and custom `⚙ Configure` UI drawer',
      'Role-scoped visibility: Portal Managers see `Portal` & `Personal` automations; `super_admin` also sees `Platform` ops jobs & Payload Jobs Queue',
      'Pause/resume any cron job, edit cadence (`5m`..`Weekly`), and 1-click Run Now',
      'Inline **⚙ Configure** tab (`GET/POST /api/jobs-ops/config` + multi-digest `<VideoHarvesterPanel />` supporting multiple named Daily Digests per portal, Liked videos, Queue playlists, and Write-Back thumbnail overlays)',
      'Strictly tenant-isolated YouTube OAuth (`YouTubeOAuth / channel`, zero fallback to Tenant 1)',
      'Guardian research watches, daily Haunted Moon drafts, source comparisons, Nimue alerts, crew escrow, engineering queue, prioritized issues, PR drafts, approved patch exports, missing share images, editorial feedback and combined repair tests in the flagship briefing',
      'LEO `manage_scheduled_jobs` & `manage_video_harvester` tools',
    ],
    manages: ['`SCHEDULED_JOBS_REGISTRY` runtime state (`ScheduledJobs / global`)', 'Dynamic processor instances (`ScheduledJobs / instances`)', 'Per-portal multi-digest profiles (`VideoHarvester / config`)', 'Payload `payload-jobs` cron queue'],
    events: ['Every cron execution emits a completion summary to AI Bus `#scheduler`'],
    logsTo: ['payload_jobs table', 'AI Bus #scheduler', 'SettingService'],
    endpoints: ['/api/jobs-ops/status', '/api/jobs-ops/instances', '/api/jobs-ops/schedule', '/api/jobs-ops/run', '/api/jobs-ops/config', '/api/harvester-ops/config', '/api/harvester-ops/subscriptions', '/api/youtube/thumbnails'],
    testSuites: ['tests/unit/youtube/video-harvester.test.ts', 'scripts/security-audit.mjs'],
    gaps: [],
    superAdminOnly: false,
  },
  {
    id: 'ops-bridge-telemetry',
    section: 'PLATFORM_OPS',
    title: 'Tenant Admin, Bridge, Telemetry, Error Logs & Backups',
    route: '/dashboard/admin',
    status: 'live_verified',
    summary: 'Super-admin Starfleet operator suite: multi-tenant directory (`/dashboard/admin`), Bridge/CIC/Telemetry/Solvency/AI Costs monitors, Error Logs, Backups, and Payload Admin (`/admin`).',
    screenshotPath: '/docs/screenshots/ops-admin.png',
    roles: ['super_admin'],
    capabilities: [
      'Cross-tenant administration & impersonation/switching via `PortalSwitcher`',
      'AI cost tracking (`/dashboard/ai-costs`), Solvency briefings, and Error Logs (`/dashboard/admin/error-logs`)',
      'Database backup status (`/dashboard/admin/backups`) and raw Payload Admin (`/admin`)',
    ],
    manages: ['All Tenants', 'System telemetry', 'Error logs', 'Backup snapshots'],
    events: ['Daily `solvency-briefing` & `verify-onboarding` crons report health to AI Bus'],
    logsTo: ['error_logs', 'AI Bus #scheduler'],
    endpoints: ['/api/solvency-ops/briefing', '/api/provision-ops/verify-onboarding'],
    testSuites: ['scripts/security-audit.mjs'],
    gaps: ['Priority 2 Automated Multi-Role User Journey & Screenshot Capture script will populate every `/docs/screenshots/*.png` slot in this App Map automatically'],
    superAdminOnly: true,
  },
] as const

export function filterAppMapEntries(opts: {
  query?: string
  section?: AppMapSectionKey | 'ALL'
  includePlatformOps?: boolean
  onlyWithGaps?: boolean
}): AppMapEntry[] {
  const q = (opts.query || '').trim().toLowerCase()
  const section = opts.section || 'ALL'
  return APP_MAP_ENTRIES.filter((entry) => {
    if (entry.superAdminOnly && !opts.includePlatformOps) return false
    if (section !== 'ALL' && entry.section !== section) return false
    if (opts.onlyWithGaps && entry.gaps.length === 0 && entry.status === 'live_verified') return false
    if (!q) return true
    const hay = [
      entry.title,
      entry.route,
      entry.status,
      entry.summary,
      ...entry.capabilities,
      ...entry.manages,
      ...entry.events,
      ...entry.logsTo,
      ...entry.endpoints,
      ...entry.testSuites,
      ...entry.gaps,
    ]
      .join(' ')
      .toLowerCase()
    return hay.includes(q)
  })
}

export function exportAppMapAsMarkdown(entries: readonly AppMapEntry[] = APP_MAP_ENTRIES): string {
  const lines: string[] = [
    `# Angel OS & Nimue — 1-to-1 Application Map (v${APP_MAP_VERSION})`,
    '',
    `Updated: ${APP_MAP_UPDATED_AT} · Total Mapped Pages: ${entries.length} · Pages With Open Gaps/Untested Wiring: ${entries.filter((e) => e.gaps.length > 0).length}`,
    '',
  ]
  for (const e of entries) {
    lines.push(`## [${e.section}] ${e.title} (\`${e.route}\`) — \`${e.status}\``)
    lines.push(e.summary)
    lines.push(`- **Roles:** ${e.roles.join(', ')}`)
    lines.push(`- **Capabilities:** ${e.capabilities.join(' · ')}`)
    lines.push(`- **Manages:** ${e.manages.join(' · ')}`)
    lines.push(`- **Events:** ${e.events.join(' · ')}`)
    lines.push(`- **Logs To:** ${e.logsTo.join(' · ')}`)
    lines.push(`- **Endpoints:** ${e.endpoints.map((ep) => `\`${ep}\``).join(', ')}`)
    lines.push(`- **Guarded By Tests:** ${e.testSuites.map((t) => `\`${t}\``).join(', ')}`)
    if (e.gaps.length > 0) {
      lines.push(`- **Known Gaps / Next Wiring:** ${e.gaps.join(' · ')}`)
    }
    lines.push('')
  }
  return lines.join('\n')
}
