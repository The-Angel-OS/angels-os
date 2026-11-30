/**
 * Platform Flagship Feature Posts Builder & Seeder (Tenant #1 — spacesangels.com)
 *
 * Replaces thin/legacy Tenant #1 posts with comprehensive, editorial-grade
 * Payload CMS Posts leveraging real R2 media, MediaText, CallToAction, and
 * interactive zero-migration blocks — one flagship post per major Angel OS pillar.
 *
 * NOTE: Strictly uses h2/h3 inside Content blocks (never h1 — Rule C).
 */
import type { Payload } from 'payload'
import { revalidatePath } from 'next/cache'
import {
  createHeadingNode,
  createLexicalContent,
  createParagraphNode,
  createUnorderedListNode,
} from '@/utilities/lexicalHelpers'

export interface FlagshipPostMediaMap {
  showcaseVideo: number | string | null
  showcaseStore: number | string | null
  showcaseCommunity: number | string | null
  mediaMerch: number | string | null
  mediaSpaces: number | string | null
}

export interface FlagshipPostSpec {
  slug: string
  title: string
  metaTitle: string
  metaDescription: string
  publishedOn: string
  imageKey: keyof FlagshipPostMediaMap
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildLayout: (mediaIds: FlagshipPostMediaMap) => any[]
}

export const PLATFORM_FLAGSHIP_POSTS: FlagshipPostSpec[] = [
  {
    slug: 'introducing-the-angel-os',
    title: 'Introducing The Angel OS',
    metaTitle: 'Introducing The Angel OS — Website, Spaces Community & Sovereign LEO AI',
    metaDescription:
      'A personal founder update on why we built Angel OS: one sovereign platform uniting your website, live Spaces community, direct payments, and LEO AI.',
    publishedOn: '2026-11-29T18:00:00.000Z',
    imageKey: 'showcaseCommunity',
    buildLayout: (mediaIds) => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Why We Built The Angel OS', 'h2'),
              createParagraphNode(
                'Every independent creator, educator, local business, and ministry eventually hits the same wall: your audience is scattered across platforms you do not own, your tools cost $140–$260+ every month, and you are one algorithm change or account freeze away from starting over.',
              ),
              createParagraphNode(
                'Angel OS started from a simple conviction: everyone deserves a sovereign digital home — a living portal where your website, your real-time community Spaces, your storefront, your bookings, and your own AI assistant (LEO) all work together under your own domain.',
              ),
              createHeadingNode('Everything Unified Under One Roof', 'h3'),
              createUnorderedListNode([
                'Instant 60-second portal launch at yourhandle.spacesangels.com (or bind your custom domain with free Cloudflare edge SSL)',
                'Live Community Spaces with topic channels, voice/video rooms, and zero algorithm suppression',
                'Direct dual-rail payments via Square & PayPal with zero platform escrow delays',
                'LEO AI trained on your own posts, courses, and video transcripts — plus OAuth 2.1 Remote MCP for your favorite external AI agents',
              ]),
            ]),
          },
        ],
      },
      ...(mediaIds.mediaSpaces != null
        ? [
            {
              blockType: 'mediaText',
              eyebrow: 'Your Digital Universe',
              heading: 'Built for Creators, Coaches, Local Businesses & Ministries',
              body: 'Whether you are mirroring a YouTube back-catalog, running a coaching academy, booking local clients, or leading a community, Angel OS adapts to your mission in 60 seconds — with 100% Article VI data sovereignty.',
              media: mediaIds.mediaSpaces,
              aspect: '16/9',
              width: 'split',
              side: 'right',
              playback: 'player',
              ctaLabel: 'Start Free Preview',
              ctaUrl: '/start',
            },
          ]
        : []),
      {
        blockType: 'content',
        blockName: 'universal-archetypes',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Built For Every Universe', 'h2'),
              createParagraphNode(
                'Explore how Angel OS powers Creators, Coaches & LMS Educators, Local Businesses, Ministries, and Agencies.',
              ),
            ]),
          },
        ],
      },
      {
        blockType: 'cta',
        richText: createLexicalContent([
          createHeadingNode('Claim Your Free Angel OS Preview', 'h2'),
          createParagraphNode(
            'Spin up your live portal in 60 seconds at $0 — connect your YouTube channel or brand, explore Spaces, and upgrade to $10/mo Creator only when you are ready to monetize.',
          ),
        ]),
        links: [
          {
            link: {
              type: 'custom',
              label: 'Launch Free in 60 Seconds',
              url: '/start',
              appearance: 'default',
            },
          },
          {
            link: {
              type: 'custom',
              label: 'Preview Live Spaces',
              url: '/spaces',
              appearance: 'outline',
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'why-ai-website-builders-stop-halfway',
    title: 'Why AI Website Builders Stop Halfway',
    metaTitle: 'Why AI Website Builders Stop Halfway — Static Pages vs. Living Community Spaces',
    metaDescription:
      'Prompting a landing page in 30 seconds is easy. Running a real business with live Spaces, memberships, bookings, and direct payments is where AI site builders stop.',
    publishedOn: '2026-11-29T17:00:00.000Z',
    imageKey: 'showcaseVideo',
    buildLayout: (mediaIds) => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('A Pretty Landing Page Is Not a Business', 'h2'),
              createParagraphNode(
                'Modern AI website builders like Lovable, Bolt, and Wix AI can generate a glossy landing page in thirty seconds. That part is solved. The trouble starts five minutes later when you try to actually run a business on it.',
              ),
              createParagraphNode(
                'Static AI pages have no real-time community rooms, no member paywalls, no PCI-compliant webhook fulfillment, no Print-on-Demand order routing, no 1-on-1 booking availability engine, and no AI assistant grounded in your live archive.',
              ),
              createHeadingNode('The Real Moat: Living Spaces + Sovereign Infrastructure', 'h3'),
              createUnorderedListNode([
                'Real-time Community Spaces hosted directly on your domain — no sending fans off to a noisy Discord or $89/mo Circle silo',
                'Direct Square & PayPal checkout wired into Memberships, Shop/POD, Events, and 1-on-1 Bookings on day one',
                'LEO AI indexed directly into your Postgres + pgvector transcript and post archive',
                'Zero DevOps headaches: Cloudflare edge SSL, multi-tenant auth, and Article VI data portability out of the box',
              ]),
            ]),
          },
        ],
      },
      {
        blockType: 'content',
        blockName: 'why-spaces-comparison',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Angel OS vs. AI Site Builders & Fragmented SaaS', 'h2'),
              createParagraphNode(
                'Compare what ships out of the box on Angel OS versus static AI site generators and stitched-together SaaS stacks.',
              ),
            ]),
          },
        ],
      },
      ...(mediaIds.showcaseCommunity != null
        ? [
            {
              blockType: 'mediaText',
              eyebrow: 'Beyond Static HTML',
              heading: 'Give Your Audience a Place They Actually Return To',
              body: 'Websites are brochures people visit once. Spaces are living rooms people come back to every week — complete with pinned #welcome guides, LEO answering newcomer FAQs, and HD live voice/video rooms.',
              media: mediaIds.showcaseCommunity,
              aspect: '16/9',
              width: 'split',
              side: 'left',
              playback: 'player',
              ctaLabel: 'See Spaces Live',
              ctaUrl: '/spaces',
            },
          ]
        : []),
      {
        blockType: 'cta',
        richText: createLexicalContent([
          createHeadingNode('Ready for More Than a Static Page?', 'h2'),
          createParagraphNode(
            'Start free on Angel OS and launch your Website + Community Space + Storefront in 60 seconds.',
          ),
        ]),
        links: [
          {
            link: {
              type: 'custom',
              label: 'Start Your Free Portal',
              url: '/start',
              appearance: 'default',
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'launch-your-portal-in-60-seconds',
    title: 'Launch Your Own Portal in 60 Seconds (Founding Alumni Offer)',
    metaTitle: 'Launch Your Own Portal in 60 Seconds — Founding Alumni Offer | Angel OS',
    metaDescription:
      'Go from zero to a live branded portal, storefront, memberships, and LEO AI in 60 seconds — starting at $0 Preview or $10/mo Creator (half of Patreon).',
    publishedOn: '2026-11-29T16:00:00.000Z',
    imageKey: 'showcaseStore',
    buildLayout: () => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('From Zero to Live Portal in Four Quick Steps', 'h2'),
              createParagraphNode(
                'You do not need a weekend of DNS tutorials or four separate SaaS subscriptions to launch your own platform. Our /start auto-provisioner builds your live portal in under a minute:',
              ),
              createUnorderedListNode([
                '1. Claim your handle (or paste your YouTube @handle to auto-import your avatar, bio, and recent videos)',
                '2. Choose your mission pillars: Memberships, Storefront & POD Merch, Community Spaces, and Bookings/Events',
                '3. Preview your live subdomain instantly at yourhandle.spacesangels.com ($0 Starter Preview)',
                '4. Connect Square or PayPal and unlock Custom Domains + Memberships + LEO AI at $10/mo Creator (4% fee — half of Patreon)',
              ]),
              createHeadingNode('Founding Alumni Offer', 'h3'),
              createParagraphNode(
                'Early builders and Next LMS alumni who launch during our Founding Alumni window get priority white-glove onboarding help inside the Builders Space, zero setup fees, and locked-in $10/mo Creator pricing.',
              ),
            ]),
          },
        ],
      },
      {
        blockType: 'content',
        blockName: 'fee-calculator',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Calculate How Much More You Keep', 'h2'),
              createParagraphNode(
                'Compare Angel OS ($10/mo + 4%) against Patreon (8–12%) + Shopify ($39) + Circle ($89) + Calendly ($12).',
              ),
            ]),
          },
        ],
      },
      {
        blockType: 'cta',
        richText: createLexicalContent([
          createHeadingNode('Reserve Your Handle Now', 'h2'),
          createParagraphNode(
            'No credit card required to preview. Launch your live site in 60 seconds.',
          ),
        ]),
        links: [
          {
            link: {
              type: 'custom',
              label: 'Start Free Preview (/start)',
              url: '/start?plan=creator',
              appearance: 'default',
            },
          },
          {
            link: {
              type: 'custom',
              label: 'Compare All Plans',
              url: '/pricing',
              appearance: 'outline',
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'join-the-angel-os-builders-space',
    title: 'Join the Angel OS Builders Space',
    metaTitle: 'Join the Angel OS Builders Space — Live Community Preview & LEO Greeter',
    metaDescription:
      'Experience Angel OS Spaces firsthand before you build. Browse open preview channels, ask LEO anything, and connect directly with fellow builders.',
    publishedOn: '2026-11-29T15:00:00.000Z',
    imageKey: 'mediaSpaces',
    buildLayout: (mediaIds) => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Experience Spaces Before You Build Your Own', 'h2'),
              createParagraphNode(
                'Not ready to spin up a portal today? Step directly into the live Angel OS Builders Space instead. You can browse open preview channels like #welcome, #announcements, and #general without even creating an account first.',
              ),
              createHeadingNode('What Happens Inside Every Angel OS Space', 'h3'),
              createUnorderedListNode([
                'Public-readable preview channels with 1-click Join gates for member-only rooms',
                'Auto-pinned #welcome guide + LEO Community Greeter answering questions from the live archive',
                'Inline YouTube video previews and HD adaptive LiveKit voice/video conferencing with session transcript archiving',
                '100% chronological, algorithm-free conversations you own completely',
              ]),
            ]),
          },
        ],
      },
      ...(mediaIds.mediaSpaces != null
        ? [
            {
              blockType: 'mediaText',
              eyebrow: 'Open Community Discovery',
              heading: 'Meet LEO and Fellow Founders Inside #welcome',
              body: 'Every portal you launch on Angel OS ships with this exact Spaces engine pre-wired — so your audience can preview your community, ask LEO about your work, and join in one click.',
              media: mediaIds.mediaSpaces,
              aspect: '16/9',
              width: 'split',
              side: 'right',
              playback: 'player',
              ctaLabel: 'Open Live Spaces Preview',
              ctaUrl: '/spaces',
            },
          ]
        : []),
      {
        blockType: 'cta',
        richText: createLexicalContent([
          createHeadingNode('Step Into the Builders Space', 'h2'),
          createParagraphNode(
            'Preview open channels right now or join free to introduce yourself and test live HD rooms.',
          ),
        ]),
        links: [
          {
            link: {
              type: 'custom',
              label: 'Preview Spaces Now',
              url: '/spaces',
              appearance: 'default',
            },
          },
          {
            link: {
              type: 'custom',
              label: 'Join Free Account',
              url: '/create-account?redirect=/dashboard/spaces',
              appearance: 'outline',
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'creator-storefronts-and-zero-inventory-pod-merch',
    title: 'Creator Storefronts & Zero-Inventory Print-on-Demand Merch',
    metaTitle: 'Creator Storefronts & Printful/Printify POD Merch | Angel OS',
    metaDescription:
      'Launch custom hoodies, tees, mugs, and digital downloads directly on your domain with Printful v2 & Printify fulfillment and direct Square/PayPal payouts.',
    publishedOn: '2026-11-29T14:00:00.000Z',
    imageKey: 'mediaMerch',
    buildLayout: (mediaIds) => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Sell Physical Merch & Digital Goods Without Inventory', 'h2'),
              createParagraphNode(
                'Angel OS turns your site into a full creator storefront with zero upfront inventory risk. Connect your own Printful or Printify store in Settings → LEO & Integrations and every paid order routes automatically to production.',
              ),
              createUnorderedListNode([
                'Direct checkout via Square (cards, Apple Pay, Google Pay) and PayPal/Venmo',
                'Public storefront open to every visitor — plus automatic discounts for paid members',
                'Creator-owned Printful OAuth 2.0 / Private Token and Printify fulfillment adapters',
                'Digital downloads, guides, courses, and paid event tickets all in one unified cart',
              ]),
            ]),
          },
        ],
      },
      {
        blockType: 'content',
        blockName: 'creator-storefront',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Live Storefront Preview', 'h2'),
              createParagraphNode(
                'Preview how physical POD merch and digital downloads appear right on your portal.',
              ),
            ]),
          },
        ],
      },
      ...(mediaIds.mediaMerch != null
        ? [
            {
              blockType: 'mediaText',
              eyebrow: 'Model A Creator Commerce',
              heading: 'Keep Your Margin and Your Customer Relationship',
              body: 'Funds settle directly into your connected Square or PayPal account — no waiting 30 days for platform payouts, and your buyer list stays 100% yours.',
              media: mediaIds.mediaMerch,
              aspect: '16/9',
              width: 'split',
              side: 'left',
              playback: 'player',
              ctaLabel: 'Launch Your Storefront',
              ctaUrl: '/start?focus=storefront',
            },
          ]
        : []),
    ],
  },
  {
    slug: 'sovereign-leo-ai-and-remote-mcp',
    title: 'Sovereign LEO AI, Live Transcript RAG & OAuth 2.1 Remote MCP',
    metaTitle: 'Sovereign LEO AI & OAuth 2.1 Remote MCP | Angel OS',
    metaDescription:
      'Meet LEO 2.0: trained on your live Postgres + pgvector video/post archive and controllable from Antigravity, ChatGPT, or Claude via tenant-pinned OAuth 2.1 Remote MCP.',
    publishedOn: '2026-11-29T13:00:00.000Z',
    imageKey: 'showcaseVideo',
    buildLayout: () => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('An AI Assistant Grounded in Your Actual Work', 'h2'),
              createParagraphNode(
                'Generic chatbots hallucinate because they do not know your archive. LEO 2.0 indexes your published posts and timestamped video transcripts into PostgreSQL full-text + pgvector HNSW embeddings — returning verified answers with clickable [MM:SS] deep links.',
              ),
              createHeadingNode('Sovereign Agent-to-LEO Remote MCP (OAuth 2.1)', 'h3'),
              createUnorderedListNode([
                'Connect external AI agents (Antigravity, ChatGPT Connectors, Claude Remote MCP) using RFC 9728 / OAuth 2.1 PKCE or scoped aos_live_ Portal API Keys',
                'Strict server-side tenant pinning — zero cross-tenant leakage',
                'Constitutional Airlock human-approval links protect destructive actions',
                'Full external-agent audit trail with 1-click token revocation in Settings → Advanced',
              ]),
            ]),
          },
        ],
      },
      {
        blockType: 'content',
        blockName: 'leo-rag-spotlight',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('LEO Live Archive Intelligence', 'h2'),
              createParagraphNode(
                'See how LEO searches thousands of indexed transcript chunks and guides visitors across your portal.',
              ),
            ]),
          },
        ],
      },
      {
        blockType: 'cta',
        richText: createLexicalContent([
          createHeadingNode('Put LEO to Work on Your Portal', 'h2'),
          createParagraphNode(
            'Launch your free portal in 60 seconds and unlock full LEO AI + YouTube RAG on the $10/mo Creator plan.',
          ),
        ]),
        links: [
          {
            link: {
              type: 'custom',
              label: 'Launch With LEO AI',
              url: '/start',
              appearance: 'default',
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'spaces-and-pluggable-channel-surfaces',
    title: 'Inside Angel OS Spaces: One Channel, Six Live Surfaces',
    metaTitle: 'Inside Angel OS Spaces — Chat, LiveKit, Notes, Tasks, Files & Pluggable Surfaces',
    metaDescription:
      'In Angel OS, every page, post, and room is a Surface for a channel — uniting real-time Chat, HD LiveKit video, Notion-style Notes, Task Boards, Files, and Books.',
    publishedOn: '2026-11-29T19:00:00.000Z',
    imageKey: 'mediaSpaces',
    buildLayout: (mediaIds) => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Everything in Angel OS Is a Surface for a Channel', 'h2'),
              createParagraphNode(
                'Most platforms force you to duct-tape six different apps together: Discord or Slack for chat, Zoom for calls, Notion for docs, Trello for tasks, Google Drive for files, and a separate CMS for your public website. Every tool has its own login, permissions, and siloed history.',
              ),
              createParagraphNode(
                'Angel OS flips that model inside out. In Angel OS, every Space is organized into Channels — and every Page, every Post, and every collaborative workspace is simply a Surface attached to a Channel. Switch surfaces in one click via the channel Applet Bar without ever losing context.',
              ),
              createHeadingNode('Six Built-In Surfaces Ready in Every Channel Today', 'h3'),
              createUnorderedListNode([
                'Real-Time Chat Surface: Chronological threads, Markdown, inline YouTube previews, pinned #welcome guides, and @LEO archive answers.',
                'LiveKit HD Voice & Video Surface: Gated conferencing powered by adaptiveStream, dynacast, and 720p/540p/180p maintain-framerate simulcast — with live captions and automatic session exit + transcript archiving straight back into the channel chat history.',
                'Notion-Like Notes Tree Surface: Hierarchical, nested living documents and wikis scoped directly to the channel.',
                'Task Board Surface: Track deliverables, milestones, and member action items right beside the conversation that spawned them.',
                'Files Browser Surface: Shared uploads, assets, and media organized per channel with zero external drive links to manage.',
                'Book & Works Viewer Surface: Structured long-form reading, courses, and study guides embedded natively inside the Space.',
              ]),
            ]),
          },
        ],
      },
      ...(mediaIds.mediaSpaces != null
        ? [
            {
              blockType: 'mediaText',
              eyebrow: 'Pluggable Surface Architecture',
              heading: 'Built to Grow With New Surfaces Without Rebuilding Your Stack',
              body: 'Because every surface plugs cleanly into the channel Applet Bar and inherits your tenant permissions, membership tiers, and identity automatically, new surfaces — from interactive polls and whiteboards to custom MCP apps — slot right into existing Spaces with zero friction.',
              media: mediaIds.mediaSpaces,
              aspect: '16/9',
              width: 'split',
              side: 'right',
              playback: 'player',
              ctaLabel: 'Preview Live Spaces',
              ctaUrl: '/spaces',
            },
          ]
        : []),
      ...(mediaIds.showcaseCommunity != null
        ? [
            {
              blockType: 'mediaText',
              eyebrow: 'Public Discovery + Member Gates',
              heading: 'Let Visitors Taste the Community Before They Sign Up',
              body: 'Open channels like #welcome, #announcements, and #general render as Circle/Skool-style public previews at /spaces — complete with an interactive LEO Community Greeter — while private and paid member rooms stay cleanly gated behind 1-click Join and Membership tiers.',
              media: mediaIds.showcaseCommunity,
              aspect: '16/9',
              width: 'split',
              side: 'left',
              playback: 'player',
              ctaLabel: 'Launch Your Own Space',
              ctaUrl: '/start?focus=spaces',
            },
          ]
        : []),
      {
        blockType: 'cta',
        richText: createLexicalContent([
          createHeadingNode('Experience Multi-Surface Spaces Firsthand', 'h2'),
          createParagraphNode(
            'Browse open channels on /spaces right now or spin up your own multi-surface portal free in 60 seconds.',
          ),
        ]),
        links: [
          {
            link: {
              type: 'custom',
              label: 'Preview Spaces Live',
              url: '/spaces',
              appearance: 'default',
            },
          },
          {
            link: {
              type: 'custom',
              label: 'Start Free Portal',
              url: '/start?focus=spaces',
              appearance: 'outline',
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'the-ai-bus-and-unified-channel-architecture',
    title: 'The AI Bus & Unified Channel Architecture: How Spaces Ties Everything Together',
    metaTitle: 'The AI Bus & Unified Channel Architecture | Angel OS',
    metaDescription:
      'Discover how Angel OS connects Pages, Posts, Spaces, live Surface sync, and the real-time AI Bus into one cohesive, AI-native operating system.',
    publishedOn: '2026-11-29T18:30:00.000Z',
    imageKey: 'showcaseVideo',
    buildLayout: (mediaIds) => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Why Channels Are the Nervous System of Angel OS', 'h2'),
              createParagraphNode(
                'In traditional web apps, your CMS pages, your comments, your team chat, your video calls, and your AI assistant all live in separate databases with no shared memory. In Angel OS, Channels are the universal connective tissue that ties every part of your portal together.',
              ),
              createHeadingNode('One Shared Surface Across Every View', 'h3'),
              createUnorderedListNode([
                'Page-Backed Channels: Any public Page or Post can automatically bind to a backing channel — turning static content into a living discussion and collaboration surface.',
                'App-Wide Surface Sync: Whether you are in Dashboard Spaces, the public /spaces preview, or the floating LEO sidebar, the active Surface ({ spaceId, channelSlug }) stays synchronized live across views and browser tabs.',
                'Archived LiveKit Context: When a gated voice or video session ends, call duration, participants, and captured LiveKit transcript snippets archive directly into that channel — becoming permanently searchable by your team and LEO.',
              ]),
              createHeadingNode('Under the Hood: The AI Bus', 'h3'),
              createParagraphNode(
                'Powering every portal behind the scenes is the AI Bus — a dedicated, tenant-scoped system Space with structured message envelopes and real-time Server-Sent Event (SSE) streaming. Instead of opaque background scripts, agent actions, LEO tool executions, health telemetry, and federation handoffs flow over the same observable, auditable channel fabric.',
              ),
              createUnorderedListNode([
                'Real-Time Event Streaming: Live SSE updates deliver messages, agent replies, and status changes instantly without heavy polling.',
                'Tenant-Pinned Isolation: Every Space, Channel, and AI Bus stream is strictly scoped to its tenant — zero cross-tenant bleed.',
                'Constitutional Observability: Every automated action and Remote MCP call is logged transparently so portal owners stay in full command.',
              ]),
            ]),
          },
        ],
      },
      {
        blockType: 'content',
        blockName: 'leo-rag-spotlight',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('LEO Intelligence Woven Into Every Channel', 'h2'),
              createParagraphNode(
                'LEO reads your indexed posts, transcripts, and channel context to guide visitors, greet newcomers, and automate operations across your entire portal.',
              ),
            ]),
          },
        ],
      },
      ...(mediaIds.showcaseVideo != null
        ? [
            {
              blockType: 'mediaText',
              eyebrow: 'Unified Operating System',
              heading: 'One Architecture. Infinite Use Cases.',
              body: 'Creators, coaches, local service providers, ministries, and agencies all run on the exact same Channel + Surface + AI Bus foundation — meaning every upgrade we ship makes every portal smarter overnight.',
              media: mediaIds.showcaseVideo,
              aspect: '16/9',
              width: 'split',
              side: 'right',
              playback: 'player',
              ctaLabel: 'Build Your Portal in 60s',
              ctaUrl: '/start',
            },
          ]
        : []),
      {
        blockType: 'cta',
        richText: createLexicalContent([
          createHeadingNode('Put the Unified Channel Architecture to Work', 'h2'),
          createParagraphNode(
            'Launch your own Angel OS portal free at /start or step into the live Builders Space to see it in action.',
          ),
        ]),
        links: [
          {
            link: {
              type: 'custom',
              label: 'Start Free Preview',
              url: '/start',
              appearance: 'default',
            },
          },
          {
            link: {
              type: 'custom',
              label: 'Explore Spaces',
              url: '/spaces',
              appearance: 'outline',
            },
          },
        ],
      },
    ],
  },
]

export async function syncPlatformFlagshipPosts(
  payload: Payload,
  platformTenantId: number | string,
  mediaIds: FlagshipPostMediaMap,
  archiveLegacyPosts = true,
): Promise<{
  created: string[]
  updated: string[]
  archivedLegacy: number
}> {
  const created: string[] = []
  const updated: string[] = []
  const flagshipSlugs = new Set(PLATFORM_FLAGSHIP_POSTS.map((p) => p.slug))

  for (const spec of PLATFORM_FLAGSHIP_POSTS) {
    const existing = await payload.find({
      collection: 'posts',
      where: {
        and: [{ slug: { equals: spec.slug } }, { tenant: { equals: platformTenantId } }],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })

    const heroMediaId = mediaIds[spec.imageKey] ?? mediaIds.showcaseCommunity ?? mediaIds.showcaseVideo ?? null
    const data = {
      title: spec.title,
      slug: spec.slug,
      tenant: platformTenantId as never,
      access: 'public' as const,
      publishedOn: spec.publishedOn,
      _status: 'published' as const,
      hero: {
        type: heroMediaId != null ? ('mediumImpact' as const) : ('lowImpact' as const),
        richText: createLexicalContent([
          createHeadingNode(spec.title, 'h1'),
          createParagraphNode(spec.metaDescription),
        ]),
        ...(heroMediaId != null ? { media: heroMediaId as never } : {}),
      },
      layout: spec.buildLayout(mediaIds) as never,
      meta: {
        title: spec.metaTitle,
        description: spec.metaDescription,
        ...(heroMediaId != null ? { image: heroMediaId as never } : {}),
      },
    }

    if (existing.docs?.[0]) {
      await payload.update({
        collection: 'posts',
        id: existing.docs[0].id,
        data: data as never,
        overrideAccess: true,
        context: { disableTranscriptIndex: true },
      })
      updated.push(spec.slug)
    } else {
      await payload.create({
        collection: 'posts',
        data: data as never,
        overrideAccess: true,
        context: { disableTranscriptIndex: true },
      })
      created.push(spec.slug)
    }

    try {
      revalidatePath(`/posts/${spec.slug}`)
      revalidatePath(`/en/posts/${spec.slug}`)
    } catch {
      /* non-fatal outside Next cache */
    }
  }

  let archivedLegacy = 0
  if (archiveLegacyPosts) {
    const allPublished = await payload.find({
      collection: 'posts',
      where: {
        and: [{ tenant: { equals: platformTenantId } }, { _status: { equals: 'published' } }],
      },
      limit: 100,
      depth: 0,
      overrideAccess: true,
    })

    for (const doc of allPublished.docs as Array<{ id: number | string; slug?: string | null }>) {
      if (doc.slug && flagshipSlugs.has(doc.slug)) continue
      await payload.update({
        collection: 'posts',
        id: doc.id,
        data: { _status: 'draft' } as never,
        overrideAccess: true,
        context: { disableTranscriptIndex: true },
      })
      archivedLegacy++
    }
  }

  try {
    revalidatePath('/posts')
    revalidatePath('/en/posts')
    revalidatePath('/')
    revalidatePath('/en')
  } catch {
    /* non-fatal */
  }

  return { created, updated, archivedLegacy }
}
