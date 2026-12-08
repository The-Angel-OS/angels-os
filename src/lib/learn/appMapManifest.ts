/**
 * Angel OS 1-to-1 Application & Dashboard Map Manifest
 *
 * Canonical, machine-readable architectural truth layer that mirrors the Creator
 * Studio sidebar (`nav-config.ts`), Brochure Site, and Super-Admin Platform Ops
 * 1-to-1. Powers `/dashboard/learn` for humans AND serves as a zero-hallucination
 * self-knowledge meta-layer for LEO & AI agents.
 *
 * Zero DB migrations: pure typed manifest with optional auto-captured screenshot
 * slots (`/docs/screenshots/<id>.png`) populated by the Multi-Role Audit suite.
 */

export type AppMapSectionKey =
  | 'STUDIO'
  | 'CONTENT'
  | 'MONETIZE'
  | 'AUDIENCE'
  | 'SETTINGS'
  | 'SUPPORT'
  | 'ACCOUNT'
  | 'BROCHURE'
  | 'PLATFORM_OPS'

export type AppMapRole =
  | 'guest'
  | 'free_member'
  | 'paid_member'
  | 'tenant_admin'
  | 'super_admin'

export interface AppMapEntry {
  id: string
  section: AppMapSectionKey
  title: string
  route: string
  summary: string
  screenshotPath: string
  roles: AppMapRole[]
  manages: string[]
  events: string[]
  logsTo: string[]
  endpoints: string[]
  testSuites: string[]
  superAdminOnly?: boolean
}

export const APP_MAP_SECTIONS: ReadonlyArray<{
  key: AppMapSectionKey
  label: string
  description: string
  superAdminOnly?: boolean
}> = [
  { key: 'STUDIO', label: 'STUDIO', description: 'Daily command center, Spaces, and live site preview' },
  { key: 'CONTENT', label: 'CONTENT', description: 'Pages, Posts & Videos, Media Library, KDP Book Studio, and Comments' },
  { key: 'MONETIZE', label: 'MONETIZE', description: 'Memberships, Shop & POD Orders, Paid Events, and 1-on-1 Bookings' },
  { key: 'AUDIENCE', label: 'AUDIENCE', description: 'Members, Team roles, and CRM Contacts' },
  { key: 'SETTINGS', label: 'SETTINGS', description: 'Unified 6-Tab Settings Hub (Branding, Domains, Payments, LEO, Plan, Advanced)' },
  { key: 'SUPPORT', label: 'SUPPORT', description: 'ServiceNow-lite Incident Ticketing & Staff Queue' },
  { key: 'ACCOUNT', label: 'ACCOUNT', description: 'Personal profile, order history, and shipping addresses' },
  { key: 'BROCHURE', label: 'BROCHURE SITE', description: 'Public-facing portal pages, Watch Pane, 3D Atlas, and /start onboarding' },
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
    summary: 'Creator Studio home cockpit with KPI cards, quick actions, active incidents, and portal status.',
    screenshotPath: '/docs/screenshots/studio-overview.png',
    roles: ['free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    manages: ['Portal KPIs', 'Quick-launch creator actions', 'Recent orders & open ticket counts'],
    events: ['Reads tenant-scoped counts via Payload Local API', 'Resolves active portal plan capabilities'],
    logsTo: ['site_visits'],
    endpoints: ['/api/health', '/api/tickets-ops/mine'],
    testSuites: ['tests/unit/pages/dashboardOverview.test.ts', 'scripts/security-audit.mjs'],
  },
  {
    id: 'studio-spaces',
    section: 'STUDIO',
    title: 'Spaces',
    route: '/dashboard/spaces',
    summary: 'Real-time community chat rooms, Private LEO DM (`dm-{userId}-leo`), LiveKit calls, Kanban, Polls, Files, and Arcade.',
    screenshotPath: '/docs/screenshots/studio-spaces.png',
    roles: ['free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    manages: ['Spaces', 'Channels', 'Messages', 'Pinned messages', 'Reactions', 'Polls', 'Tasks', 'LiveKit rooms'],
    events: [
      'Message send triggers @mention parsing & non-blocking email copies',
      'LEO responds in dm-{userId}-leo or on @LEO mention using 28 creator tools + RAG',
      'LiveKit call exit archives transcript snippets into channel history',
    ],
    logsTo: ['messages collection', 'Spaces #harvester-log / #uap-wire', 'AI Bus #scheduler'],
    endpoints: ['/api/chat/send', '/api/chat/react', '/api/livekit/token', '/api/spaces-ops/digest-cron'],
    testSuites: ['tests/unit/utilities/leoOqtaneTools.test.ts', 'scripts/security-audit.mjs'],
  },

  // ── CONTENT ───────────────────────────────────────────────────────────────
  {
    id: 'content-pages',
    section: 'CONTENT',
    title: 'Pages & Site Menu Studio',
    route: '/dashboard/pages',
    summary: 'Two-pane Page Tree Editor (drag-and-drop nesting, access badges) paired with Derived Sections header menu ordering.',
    screenshotPath: '/docs/screenshots/content-pages.png',
    roles: ['tenant_admin', 'super_admin'],
    manages: ['Pages collection', 'Header navigation order (`navOverrides`)', 'Page access levels (`public`, `authenticated`, `members`)'],
    events: ['Page save triggers ISR revalidation (`revalidatePage`)', 'Delete captures snapshot in Recycle Bin (`beforeDelete`)'],
    logsTo: ['Recycle Bin (SettingService)', 'Payload versions (`_pages_v`)'],
    endpoints: ['/api/page-tree-ops/*', '/api/provision-ops/*'],
    testSuites: ['tests/unit/utilities/pagesNav.test.ts', 'tests/unit/components/HeaderNav.test.ts'],
  },
  {
    id: 'content-posts',
    section: 'CONTENT',
    title: 'Posts & Videos',
    route: '/dashboard/posts',
    summary: 'Unified editorial & YouTube video archive with duration metadata, framed clip pointers, Transcript blocks, and 3D Geo-Atlas pins.',
    screenshotPath: '/docs/screenshots/content-posts.png',
    roles: ['tenant_admin', 'super_admin'],
    manages: ['Posts collection (`durationSeconds`, `videoMeta`, `geo`, `Transcript` blocks)', 'Categories', 'Daily Précis briefings'],
    events: [
      'afterChange defers `indexPostTranscripts` into `post_transcript_chunks` (`tsvector` + `pgvector` HNSW)',
      'afterDelete purges RAG chunks & captures Recycle Bin snapshot',
      'Daily `video-harvester` cron polls channels, syncs Unlisted playlists, and publishes Daily Précis',
    ],
    logsTo: ['post_transcript_chunks', 'Spaces #harvester-log', 'Spaces #uap-wire', 'Recycle Bin'],
    endpoints: ['/api/archive-feed', '/api/geo-posts', '/api/youtube/poll', '/api/harvester-ops/config', '/api/harvester-ops/run'],
    testSuites: ['tests/unit/youtube/video-harvester.test.ts', 'tests/unit/youtube/thumbnailEnhancer.test.ts'],
  },
  {
    id: 'content-media',
    section: 'CONTENT',
    title: 'Media Library & Budget Shield',
    route: '/dashboard/media',
    summary: 'Google Photos-style infinite Media Browser with lightbox, permanent R2 rotation, Plan Storage/AI Vision meters, and Photoblog Compiler.',
    screenshotPath: '/docs/screenshots/content-media.png',
    roles: ['tenant_admin', 'super_admin'],
    manages: ['Media collection (Cloudflare R2)', 'Per-plan storage & AI Vision quotas', 'Snap & Sync photo/receipt routing'],
    events: [
      'Uploads enforce plan storage & max-file limits (`mediaQuotas.ts`)',
      'Auto-route classifies receipts vs photos via Gemini Flash into #receipts / #photos',
      'Compile Photoblog drafts a gallery Post from daily photos',
    ],
    logsTo: ['Media collection', 'SettingService AI Vision usage ledger', 'Spaces #photos / #receipts'],
    endpoints: ['/api/media-ops/usage', '/api/media-ops/auto-route', '/api/media-ops/compile-photoblog', '/api/media-ops/rotate'],
    testSuites: ['tests/unit/utilities/mediaQuotas.test.ts'],
  },
  {
    id: 'content-kdp',
    section: 'CONTENT',
    title: 'Book Studio (KDP)',
    route: '/dashboard/kdp-studio',
    summary: 'Self-contained KDP & Coloring Book Studio with Gemini Book Architect, B&W line-art generation, binary PDF 1.4 export, and 1-click store publishing.',
    screenshotPath: '/docs/screenshots/content-kdp.png',
    roles: ['tenant_admin', 'super_admin'],
    manages: ['KDP book projects (SettingService)', 'Interior & full-wrap cover PDFs', 'Digital storefront product listings'],
    events: ['Generates KDP spine/bleed math & printable PDFs via sharp', 'Publishes digital download Products'],
    logsTo: ['SettingService (KdpStudio)', 'Products collection'],
    endpoints: ['/api/kdp-ops/projects', '/api/kdp-ops/plan', '/api/kdp-ops/generate-page', '/api/kdp-ops/export-pdf'],
    testSuites: ['tests/unit/kdp/kdpStudio.test.ts', 'scripts/security-audit.mjs'],
  },

  // ── MONETIZE ──────────────────────────────────────────────────────────────
  {
    id: 'monetize-memberships',
    section: 'MONETIZE',
    title: 'Memberships & Tiers',
    route: '/dashboard/memberships',
    summary: 'Patreon-style recurring membership tiers, member access gates (`JoinToUnlockModal`), and automatic Square/PayPal platform fee splits.',
    screenshotPath: '/docs/screenshots/monetize-memberships.png',
    roles: ['tenant_admin', 'super_admin'],
    manages: ['Membership tiers', 'Active member subscriptions', 'Gated content unlock rules'],
    events: ['Checkout redirects to Square/PayPal hosted link with returnPath', 'Webhook fulfills membership & unlocks gated Posts/Pages'],
    logsTo: ['Payment audit ledger (SettingService)', 'Orders / Subscriptions'],
    endpoints: ['/api/payment-ops/*', '/api/membership-ops/checkout'],
    testSuites: ['scripts/test-payments-sandbox.mjs', 'tests/unit/payments/event-ticket-pod.test.ts'],
  },
  {
    id: 'monetize-shop',
    section: 'MONETIZE',
    title: 'Shop, Products & POD Orders',
    route: '/dashboard/products',
    summary: 'Creator storefront catalog with Printful OAuth 2.0 / Printify Print-on-Demand fulfillment and order lifecycle tracking.',
    screenshotPath: '/docs/screenshots/monetize-shop.png',
    roles: ['tenant_admin', 'super_admin'],
    manages: ['Products collection', 'Orders collection', 'Model A creator-owned POD credentials'],
    events: ['Paid order triggers `podAdapter` dispatch to Printful/Printify and advances status to `in_production`'],
    logsTo: ['Orders collection', 'SettingService POD fulfillment logs'],
    endpoints: ['/api/payment-ops/checkout', '/api/payment-ops/confirm', '/api/fulfillment/pod/*'],
    testSuites: ['tests/unit/payments/event-ticket-pod.test.ts'],
  },
  {
    id: 'monetize-events',
    section: 'MONETIZE',
    title: 'Events & Paid Ticketing',
    route: '/dashboard/events',
    summary: 'Live or virtual events with paid Square/PayPal tickets, automatic platform fee deduction, and idempotent attendee registration.',
    screenshotPath: '/docs/screenshots/monetize-events.png',
    roles: ['tenant_admin', 'super_admin'],
    manages: ['Events collection', 'EventRegistrations collection'],
    events: ['`POST /api/event-ops/checkout` creates checkout intent', 'Payment webhook creates confirmed EventRegistration', '`events-complete` cron marks past events completed'],
    logsTo: ['EventRegistrations', 'AI Bus #scheduler'],
    endpoints: ['/api/event-ops/checkout', '/api/event-ops/complete'],
    testSuites: ['tests/unit/payments/event-ticket-pod.test.ts'],
  },
  {
    id: 'monetize-bookings',
    section: 'MONETIZE',
    title: 'Bookings & Availability',
    route: '/dashboard/bookings',
    summary: 'Unified 1-on-1 services, availability windows, and client appointment bookings with Google Calendar sync.',
    screenshotPath: '/docs/screenshots/monetize-bookings.png',
    roles: ['tenant_admin', 'super_admin'],
    manages: ['Services', 'Availability', 'Bookings / Appointments'],
    events: ['Booking payment triggers confirmation & optional Google Calendar event creation'],
    logsTo: ['Bookings collection'],
    endpoints: ['/api/payment-ops/*', '/api/auth/google'],
    testSuites: ['scripts/test-payments-sandbox.mjs'],
  },

  // ── AUDIENCE ──────────────────────────────────────────────────────────────
  {
    id: 'audience-contacts',
    section: 'AUDIENCE',
    title: 'Members, Team & CRM Contacts',
    route: '/dashboard/contacts',
    summary: 'Tenant member roles, team invitations, CRM contacts, and warmup-paced email drip sequences (`sequence-tick`).',
    screenshotPath: '/docs/screenshots/audience-contacts.png',
    roles: ['tenant_admin', 'super_admin'],
    manages: ['TenantMemberships', 'Contacts collection', 'Drip sequence enrollments'],
    events: ['`sequence-tick` cron dispatches up to 40 warmup-paced emails/day with 1-click `/unsubscribe/[token]`'],
    logsTo: ['Contacts collection', 'AI Bus #scheduler'],
    endpoints: ['/api/sequence-ops/tick', '/api/provision-ops/stage-sprint-g'],
    testSuites: ['scripts/security-audit.mjs'],
  },

  // ── SETTINGS ──────────────────────────────────────────────────────────────
  {
    id: 'settings-hub',
    section: 'SETTINGS',
    title: '6-Tab Settings Hub',
    route: '/dashboard/admin/settings',
    summary: 'Unified portal configuration: Branding & General, Domains & Menu (Cloudflare for SaaS), Payments & Payouts (Square/PayPal), LEO & Integrations (YouTube/Calendar/POD), Plan & Billing, and Advanced (Sovereign OAuth 2.1 MCP & Airlock).',
    screenshotPath: '/docs/screenshots/settings-hub.png',
    roles: ['tenant_admin', 'super_admin'],
    manages: [
      'Tenant branding & Endeavor identity',
      'Custom domain bindings (Cloudflare Custom Hostnames)',
      'Square OAuth & PayPal credentials',
      'YouTube OAuth (`youtube.force-ssl`) & Google Calendar',
      'Portal Plan ($0/$10/$29/$79)',
      'Sovereign MCP API keys (`aos_live_...`) & Constitutional Airlock',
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
      '/api/mcp-key-ops/*',
    ],
    testSuites: ['tests/unit/domains/cloudflareSaaS.test.ts', 'scripts/security-audit.mjs'],
  },

  // ── SUPPORT ───────────────────────────────────────────────────────────────
  {
    id: 'support-incidents',
    section: 'SUPPORT',
    title: 'Support & Incident Queue',
    route: '/dashboard/support',
    summary: 'ServiceNow-lite Incident Ticketing (`INC-0000XX`) with user self-service tracking and staff-gated resolution queue (`/dashboard/tickets`).',
    screenshotPath: '/docs/screenshots/support-incidents.png',
    roles: ['free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    manages: ['Support tickets', 'Assignees', 'Resolutions', 'Staff-only `internalNotes` (stripped from user API)'],
    events: ['Ticket create/update notifies requester and logs status transitions'],
    logsTo: ['Tickets collection'],
    endpoints: ['/api/tickets-ops/mine', '/api/tickets-ops/update'],
    testSuites: ['tests/unit/endpoints/tickets-ops.test.ts', 'scripts/security-audit.mjs'],
  },

  // ── ACCOUNT ───────────────────────────────────────────────────────────────
  {
    id: 'account-profile',
    section: 'ACCOUNT',
    title: 'Account, Orders & Addresses',
    route: '/dashboard/account',
    summary: 'Personal profile settings, order receipts, and shipping addresses scoped strictly to the authenticated user.',
    screenshotPath: '/docs/screenshots/account-profile.png',
    roles: ['free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    manages: ['User profile', 'Personal shipping addresses', 'Purchase history'],
    events: ['Profile updates persist to Users collection'],
    logsTo: ['Users collection'],
    endpoints: ['/api/users/me'],
    testSuites: ['scripts/security-audit.mjs'],
  },

  // ── BROCHURE SITE ─────────────────────────────────────────────────────────
  {
    id: 'brochure-home-atlas',
    section: 'BROCHURE',
    title: 'Portal Home, Daily Précis & 3D Globe Atlas',
    route: '/',
    summary: 'Public portal home page combining above-the-fold Daily Précis briefings, 3D Spy-Satellite Globe Atlas (`globeAtlas`), and Patreon-style creator storefronts.',
    screenshotPath: '/docs/screenshots/brochure-home.png',
    roles: ['guest', 'free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    manages: ['Published Home Page layout blocks', 'Live `/api/geo-posts` pins', 'Daily Précis banner'],
    events: ['Public visits log lightweight analytics (`site_visits`)', 'Globe fetches live tenant pins dynamically'],
    logsTo: ['site_visits'],
    endpoints: ['/api/geo-posts', '/api/archive-feed'],
    testSuites: ['tests/unit/pages/pages.test.ts', 'tests/unit/youtube/video-harvester.test.ts'],
  },
  {
    id: 'brochure-watch-pane',
    section: 'BROCHURE',
    title: 'Video Post Watch Pane & Clip Index',
    route: '/posts',
    summary: 'YouTube-esque 2-pane theater player with in-place `seekTo()`, framed Best Part jump button, indexed TikTok/clip pointers, duration/Road Trip pills, and searchable transcript.',
    screenshotPath: '/docs/screenshots/brochure-watch-pane.png',
    roles: ['guest', 'free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    manages: ['Public & members-only Post rendering', 'URL `?t=<seconds>` deep links', 'MembersOnlyGate / JoinToUnlockModal'],
    events: ['Clicking clip pointers seeks player via YouTube IFrame postMessage & syncs `?t=` URL param'],
    logsTo: ['site_visits'],
    endpoints: ['/api/archive-feed'],
    testSuites: ['tests/unit/youtube/video-harvester.test.ts'],
  },
  {
    id: 'brochure-start',
    section: 'BROCHURE',
    title: '60-Second Portal Provisioner (/start)',
    route: '/start',
    summary: 'Public creator onboarding wizard: paste a YouTube @handle/URL to auto-fill branding, mirror recent videos, reserve `handle.spacesangels.com`, and launch.',
    screenshotPath: '/docs/screenshots/brochure-start.png',
    roles: ['guest', 'free_member', 'paid_member', 'tenant_admin', 'super_admin'],
    manages: ['Self-serve Tenant provisioning', 'Initial Spaces & youtube_channel Connector'],
    events: ['`POST /api/portal-ops/youtube-preview` resolves channel RSS', '`POST /api/portal-ops/self-provision` creates Tenant, Spaces, and mirrors 6 videos'],
    logsTo: ['Tenants collection', 'Spaces collection', 'Connectors collection'],
    endpoints: ['/api/portal-ops/youtube-preview', '/api/portal-ops/self-provision'],
    testSuites: ['tests/unit/pages/pages.test.ts'],
  },

  // ── PLATFORM OPS (super_admin) ────────────────────────────────────────────
  {
    id: 'ops-jobs',
    section: 'PLATFORM_OPS',
    title: 'Scheduled Jobs Console',
    route: '/dashboard/admin/jobs',
    summary: 'Live cron control plane for all recurring jobs (`youtube-poll`, `video-harvester`, `sequence-tick`, `spaces-digest`, etc.) with pause toggles and editable cadences.',
    screenshotPath: '/docs/screenshots/ops-jobs.png',
    roles: ['super_admin'],
    manages: ['`SCHEDULED_JOBS_REGISTRY` runtime state (`ScheduledJobs / global`)', 'Payload `payload-jobs` cron queue'],
    events: ['Every cron execution emits a completion summary to AI Bus `#scheduler`'],
    logsTo: ['payload_jobs table', 'AI Bus #scheduler', 'SettingService'],
    endpoints: ['/api/jobs-ops/status', '/api/jobs-ops/schedule', '/api/jobs-ops/run'],
    testSuites: ['tests/unit/youtube/video-harvester.test.ts', 'scripts/security-audit.mjs'],
    superAdminOnly: true,
  },
  {
    id: 'ops-recycle-bin',
    section: 'PLATFORM_OPS',
    title: 'Recycle Bin ("Healing Wand")',
    route: '/dashboard/recycle-bin',
    summary: 'Collision-safe 1-click restore for soft-captured deleted Pages, Posts, Products, and Spaces.',
    screenshotPath: '/docs/screenshots/ops-recycle-bin.png',
    roles: ['tenant_admin', 'super_admin'],
    manages: ['Deleted document snapshots captured via `beforeDelete` hooks'],
    events: ['Restore recreates the document with collision-safe slug handling'],
    logsTo: ['SettingService (RecycleBin)'],
    endpoints: ['/api/recycle-bin-ops/*'],
    testSuites: ['tests/unit/utilities/leoOqtaneTools.test.ts', 'scripts/security-audit.mjs'],
    superAdminOnly: true,
  },
  {
    id: 'ops-permissions-redirects',
    section: 'PLATFORM_OPS',
    title: 'Permissions Matrix, Redirects & Site Log',
    route: '/dashboard/admin/permissions',
    summary: 'Visual 3-state Role × Permission grid, 301 URL Redirects manager, Portal Blueprint cloning, and Cloudflare-style Traffic Analytics (`/dashboard/admin/site-log`).',
    screenshotPath: '/docs/screenshots/ops-permissions.png',
    roles: ['super_admin'],
    manages: ['`permissions` table', 'Redirects collection', 'Site Templates', 'Traffic Analytics (`site_visits`)'],
    events: ['Permission updates evaluate live in `PermissionService`', '`log-consolidate` prunes aged bot visits'],
    logsTo: ['permissions table', 'site_visits table'],
    endpoints: ['/api/permissions-ops/*', '/api/redirects-ops/*', '/api/template-ops/*'],
    testSuites: ['scripts/security-audit.mjs'],
    superAdminOnly: true,
  },
] as const

export function filterAppMapEntries(opts: {
  query?: string
  section?: AppMapSectionKey | 'ALL'
  includePlatformOps?: boolean
}): AppMapEntry[] {
  const q = (opts.query || '').trim().toLowerCase()
  const section = opts.section || 'ALL'
  return APP_MAP_ENTRIES.filter((entry) => {
    if (entry.superAdminOnly && !opts.includePlatformOps) return false
    if (section !== 'ALL' && entry.section !== section) return false
    if (!q) return true
    const hay = [
      entry.title,
      entry.route,
      entry.summary,
      ...entry.manages,
      ...entry.events,
      ...entry.logsTo,
      ...entry.endpoints,
      ...entry.testSuites,
    ]
      .join(' ')
      .toLowerCase()
    return hay.includes(q)
  })
}

export function exportAppMapAsMarkdown(entries: readonly AppMapEntry[] = APP_MAP_ENTRIES): string {
  const lines: string[] = [
    '# Angel OS — 1-to-1 Dashboard & Application Map',
    '',
    `Total Mapped Pages: ${entries.length}`,
    '',
  ]
  for (const e of entries) {
    lines.push(`## [${e.section}] ${e.title} (\`${e.route}\`)`)
    lines.push(e.summary)
    lines.push(`- **Roles:** ${e.roles.join(', ')}`)
    lines.push(`- **Manages:** ${e.manages.join(' · ')}`)
    lines.push(`- **Events:** ${e.events.join(' · ')}`)
    lines.push(`- **Logs To:** ${e.logsTo.join(' · ')}`)
    lines.push(`- **Endpoints:** ${e.endpoints.map((ep) => `\`${ep}\``).join(', ')}`)
    lines.push(`- **Guarded By Tests:** ${e.testSuites.map((t) => `\`${t}\``).join(', ')}`)
    lines.push('')
  }
  return lines.join('\n')
}
