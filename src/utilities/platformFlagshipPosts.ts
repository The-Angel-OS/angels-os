/**
 * Platform Flagship Feature Posts Builder & Seeder (Tenant #1 — spacesangels.com)
 *
 * Comprehensive, long-form editorial Payload CMS Posts leveraging real R2 media,
 * Banner callouts, MediaText split bands, CallToAction blocks, and interactive
 * zero-migration widgets — one deep-dive flagship post per major Angel OS pillar.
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
  // ── 1. Introducing The Angel OS ────────────────────────────────────────────
  {
    slug: 'introducing-the-angel-os',
    title: 'Introducing The Angel OS',
    metaTitle: 'Introducing The Angel OS — Website, Spaces Community & Sovereign LEO AI',
    metaDescription:
      'A personal founder update on why we built Angel OS: one sovereign platform uniting your website, live Spaces community, direct payments, and LEO AI.',
    publishedOn: '2026-11-29T20:00:00.000Z',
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
                'Every independent creator, educator, local business, and ministry eventually hits the exact same wall. You spend years building trust with an audience, only to realize you do not actually own the ground you are standing on. Your videos live on YouTube, your community is fractured across Discord and Facebook Groups, your store is rented from Shopify, your memberships are taxed 8% to 12% by Patreon, and your calendar lives on Calendly. By the time you stitch it all together, you are paying $140 to $260+ every single month — and you are still one algorithm shift or sudden account freeze away from losing everything.',
              ),
              createParagraphNode(
                'Angel OS was born out of a stubborn conviction: independent builders deserve a sovereign digital home. Not another thin brochure website, and not another walled-garden SaaS that holds your member list hostage — a complete, multi-tenant operating system where your Website, your real-time Community Spaces, your Storefront, your Bookings, your Courses, and your own AI Assistant (LEO) all work together under your own domain.',
              ),
              createHeadingNode('From Next LMS to a Full Living Universe', 'h3'),
              createParagraphNode(
                'Many of our earliest supporters first met us through Next LMS. As we worked with real educators, YouTube creators, ministries, and local service providers, we realized that publishing content or courses is only half the equation. What turns casual visitors into lifelong supporters is having a living community Space right beside your work, direct payouts that never sit in platform escrow, and an AI guide that actually knows your archive.',
              ),
              createUnorderedListNode([
                '60-Second Portal Launch: Reserve yourname.spacesangels.com free at /start, or paste your YouTube @handle to auto-import your avatar, bio, and recent videos.',
                'Live Multi-Surface Spaces: Every Space gives your members chronological Chat, HD LiveKit voice & video rooms, Notion-style Notes, Kanban Tasks, Files, and Books.',
                'Direct Dual-Rail Payments: Connect Square (cards, Apple Pay, Google Pay) and PayPal/Venmo so revenue settles straight into your account at 4% on our $10/mo Creator plan (half of Patreon) or 0% on Studio.',
                'Sovereign LEO AI + OAuth 2.1 Remote MCP: LEO indexes your posts and timestamped video transcripts into PostgreSQL + pgvector RAG — and lets you control your portal from Antigravity, ChatGPT, or Claude with Constitutional Airlock guardrails.',
              ]),
            ]),
          },
        ],
      },
      {
        blockType: 'banner',
        style: 'info',
        content: createLexicalContent([
          createParagraphNode(
            'Article VI Data Sovereignty Guarantee: You always own your member roster, orders, posts, and media. Export your entire portal anytime with our one-click Suitcase export — zero lock-in, ever.',
          ),
        ]),
      },
      ...(mediaIds.mediaSpaces != null
        ? [
            {
              blockType: 'mediaText',
              eyebrow: 'Already Proven in Production',
              heading: 'Real Portals Running Live on Angel OS Today',
              body: 'Angel OS is not vaporware or a slide deck. Today it powers live production universes including Clearwater Cruisin\' Ministries (1,506 mirrored videos & 4,539 indexed transcript chunks), the MLB Old World & Tartaria Archive (437 posts & 6,941 transcript chunks), and interactive 3D Spy-Satellite Geo-Atlases for UAP and NDE research — all running on the exact same multi-tenant core you get at /start.',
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
                'Switch between Creators, Coaches & LMS Educators, Local Businesses, Ministries, and Agencies to see how Angel OS adapts to your mission.',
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

  // ── 2. Why AI Website Builders Stop Halfway ────────────────────────────────
  {
    slug: 'why-ai-website-builders-stop-halfway',
    title: 'Why AI Website Builders Stop Halfway',
    metaTitle: 'Why AI Website Builders Stop Halfway — Static Pages vs. Living Community Spaces',
    metaDescription:
      'Prompting a landing page in 30 seconds is easy. Running a real business with live Spaces, memberships, bookings, and direct payments is where AI site builders stop.',
    publishedOn: '2026-11-29T19:30:00.000Z',
    imageKey: 'showcaseVideo',
    buildLayout: (mediaIds) => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('A Pretty Landing Page Is Only 10% of a Real Business', 'h2'),
              createParagraphNode(
                'Prompt-to-site tools like Lovable, Bolt, v0, and Wix AI have made generating a glossy landing page effortless. Type two sentences, wait thirty seconds, and you have a hero gradient, three feature cards, and a pricing table. That demo feels magical — right up until Day 2, when you actually try to run a real creator brand or service business on top of it.',
              ),
              createParagraphNode(
                'The moment you need paying members, gated videos, Print-on-Demand merch fulfillment, 1-on-1 client scheduling, custom-domain SSL certificates, real-time community chat, and an AI assistant that actually knows your back-catalog, static AI site builders hit a brick wall. Suddenly you are back to wiring webhooks by hand, debugging database migrations, paying for four separate SaaS subscriptions, and herding your audience into a noisy third-party Discord server.',
              ),
              createHeadingNode('Five Production Hurdles AI Site Generators Leave on Your Desk', 'h3'),
              createUnorderedListNode([
                'No Living Community Graph: Static HTML gives visitors nowhere to gather, reply, attend live voice rooms, or build relationships with each other.',
                'Fragile DIY Payments & Fulfillment: Handling idempotent Square/PayPal webhooks, membership tier renewals, event tickets, and Printful/Printify order dispatch safely is months of backend engineering.',
                'Zero Archive Memory (RAG): A generic chat widget cannot search 1,500 timestamped YouTube transcripts or 400 structured research dossiers with clickable [MM:SS] deep links.',
                'DNS, SSL & Security Maintenance: Managing Cloudflare custom hostnames, bot rate-limiting, role-based access control, and database backups is a full-time ops job.',
                'Export Code, Lose the Backend: Even when an AI builder lets you export React files, you still have to host, wire, and secure the entire operational stack yourself.',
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
              heading: 'Give Your Audience a Living Room They Actually Return To',
              body: 'Websites are brochures people skim once and close. Spaces are living universes people return to every week — complete with public preview channels at /spaces, auto-pinned #welcome guides, LEO Community Greeter answering FAQs from your archive, and HD LiveKit conferencing rooms that archive transcripts right back into chat history.',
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
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Reusable CMS Blocks for Both Humans and AI Agents', 'h3'),
              createParagraphNode(
                'Under the hood, every feature in Angel OS is built on typed Payload CMS 3.x blocks. That means you can drag, drop, and edit your pages visually in the Admin editor — AND you can tell LEO (or your external AI assistant over OAuth 2.1 Remote MCP) to update pages, publish posts, or swap hero artwork safely without ever touching raw deployment pipelines.',
              ),
            ]),
          },
        ],
      },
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

  // ── 3. Inside Angel OS Spaces: One Channel, Six Live Surfaces ──────────────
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
                'Most teams and communities live in tab-hell: Discord or Slack for chat, Zoom for live sessions, Notion for docs, Trello for tasks, Google Drive for files, and WordPress or Squarespace for public pages. Every tool forces another login, another permission model, and another place where institutional memory gets lost.',
              ),
              createParagraphNode(
                'Angel OS replaces that fragmentation with a single unifying primitive: the Channel. Every Space contains Channels, and every Page, every Post, and every collaborative workspace is simply a Surface attached to a Channel. Right in the channel header, the Applet Bar lets members flip seamlessly between six live surfaces without leaving the room or losing context.',
              ),
              createHeadingNode('Six Built-In Channel Surfaces Shipping Today', 'h3'),
              createUnorderedListNode([
                '1. Real-Time Chat Surface: Chronological, algorithm-free threads with Markdown, inline privacy-enhanced YouTube previews, pinned #welcome onboarding guides, and @LEO archive intelligence.',
                '2. LiveKit HD Voice & Video Surface: Gated conferencing configured with adaptiveStream, dynacast, and 720p/540p/180p maintain-framerate simulcast for fluid calls — complete with device pickers, screen share, live captions, and automatic call-exit + transcript snippet archiving back into the channel chat history.',
                '3. Notion-Like Notes Tree Surface: Hierarchical, drag-and-drop nested documents and living wikis stored directly on the channel — ideal for SOPs, show notes, study guides, and member resources.',
                '4. Live 3-Column Kanban Task Board Surface: Track To Do, In Progress, and Done deliverables with priority badges right beside the chat and video calls that created them.',
                '5. Unified Files & Media Browser Surface: Automatically indexes every uploaded attachment, user-uploaded image, and LEO-generated artwork across the channel or the entire Space, with 1-click Jump-to-Message context.',
                '6. Book & Works Viewer Surface: Renders ordered channel chapters, courses, and illustrated works in a clean paged or continuous scroll reader.',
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
              heading: 'Designed for Tomorrow\'s Surfaces Without Rebuilding Auth or Tenancy',
              body: 'Because every surface plugs cleanly into the channel Applet Bar and inherits your tenant permissions, membership tiers, and identity automatically, new surfaces — from interactive polls and collaborative whiteboards to custom MCP apps — drop straight into existing Spaces with zero friction.',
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
              heading: 'Let Visitors Experience Your Community Before They Sign Up',
              body: 'Open channels like #welcome, #announcements, and #general render as Circle/Skool-style read-only public previews at /spaces — complete with an interactive "Ask LEO — Community Greeter" bar — while private and paid member rooms stay cleanly gated behind 1-click Join and Membership tiers.',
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

  // ── 4. The AI Bus & Unified Channel Architecture ───────────────────────────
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
                'In conventional software stacks, your public website, your comments, your team chat, your video calls, and your AI workflows are completely blind to each other. When a customer asks a question on a product page, your team chat has no context. When a call ends on Zoom, the transcript vanishes into an email attachment nobody ever searches again.',
              ),
              createParagraphNode(
                'Angel OS solves this at the architectural root: Channels are the universal event fabric tying your entire portal together. Every human conversation, every page discussion, every archived LiveKit session, and every AI agent action flows through the exact same structured message primitive.',
              ),
              createHeadingNode('How Unified Surface Sync Works Across Your Portal', 'h3'),
              createUnorderedListNode([
                'Page-Backed Channels: Any public Page or Post can bind automatically to a backing channel — turning static articles and product pages into living collaborative surfaces.',
                'App-Wide Surface Sync (surfaceStore): Your active Surface ({ spaceId, channelSlug }) synchronizes live across Dashboard Spaces, public views, and browser tabs. And your private LEO DM channel (dm-{userId}-leo) follows you seamlessly between the brochure floating bubble and the full Spaces workspace.',
                'Permanent LiveKit Session Memory: When a gated voice or video conference ends, duration, participants, and finalized LiveKit transcript snippets archive directly into that channel — instantly searchable by both humans and LEO.',
              ]),
              createHeadingNode('Under the Hood: The AI Bus', 'h3'),
              createParagraphNode(
                'Powering every portal behind the scenes is the AI Bus — a dedicated, tenant-scoped system Space with structured bus envelopes and real-time Server-Sent Event (SSE) streaming. Rather than hiding automation inside opaque cron jobs and silent webhooks, LEO tool chains, health telemetry, error alerts, and federation handoffs stream over the same observable, auditable channel fabric.',
              ),
              createUnorderedListNode([
                'Real-Time SSE Streaming: Live deltas, tool-call indicators, and newly generated images stream into the UI the millisecond they complete.',
                'Strict Multi-Tenant Isolation: Every Space, Channel, DM membership, and AI Bus stream is pinned server-side to its tenant and verified standing — zero cross-tenant bleed.',
                'Constitutional Observability: Every automated mutation and external Remote MCP action leaves a transparent audit trail so portal owners remain 100% in command.',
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
              body: 'Creators, coaches, local service providers, ministries, and multi-client agencies all run on the exact same Channel + Surface + AI Bus foundation — meaning every capability we ship upgrades every portal on the network overnight.',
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

  // ── 5. Launch Your Own Portal in 60 Seconds (Founding Alumni Offer) ────────
  {
    slug: 'launch-your-portal-in-60-seconds',
    title: 'Launch Your Own Portal in 60 Seconds (Founding Alumni Offer)',
    metaTitle: 'Launch Your Own Portal in 60 Seconds — Founding Alumni Offer | Angel OS',
    metaDescription:
      'Go from zero to a live branded portal, storefront, memberships, and LEO AI in 60 seconds — starting at $0 Preview or $10/mo Creator (half of Patreon).',
    publishedOn: '2026-11-29T18:00:00.000Z',
    imageKey: 'showcaseStore',
    buildLayout: () => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('From Zero to a Live Branded Portal in Four Quick Steps', 'h2'),
              createParagraphNode(
                'Launching an independent platform used to mean burning a weekend configuring DNS records, stitching together four billing dashboards, and paying $140+ before you ever earned your first dollar. Our /start auto-provisioner collapses the entire launch into sixty seconds:',
              ),
              createUnorderedListNode([
                'Step 1 — Claim Your Identity: Reserve yourhandle.spacesangels.com directly, or paste your YouTube @handle to auto-import your channel avatar, bio, and recent public videos with zero API keys required.',
                'Step 2 — Preview Your Branding: Review your portal title, tagline, and mission archetype (Creator, Coach & LMS, Local Business, Ministry, or Agency Studio).',
                'Step 3 — Choose Your Revenue Pillars: Toggle Memberships & Tiers, Creator Storefront & POD Merch, Community Spaces, and Paid Events / 1-on-1 Bookings.',
                'Step 4 — Launch & Follow the 3-Step Checklist: Review your live site immediately at $0 Starter Preview, connect Square or PayPal in Settings, and upgrade to $10/mo Creator only when you are ready to unlock custom domains, memberships, and full LEO AI.',
              ]),
              createHeadingNode('Transparent Pricing Designed for Real Unit Economics', 'h3'),
              createParagraphNode(
                'Patreon takes 8% to 12% of your gross membership revenue forever. On Angel OS, our flagship $10/mo Creator plan ($99/yr) unlocks Memberships, LEO AI + YouTube RAG, Custom Domains, Bookings, Events, and POD Merch at just a 4% platform fee — literally half of Patreon. As your revenue grows, $29/mo Creator Pro drops the fee to 1.5% (plus white-label footer removal and 3 portals), and $79/mo Studio drops it to 0% across up to 10 portals.',
              ),
              createHeadingNode('Founding Alumni Offer', 'h3'),
              createParagraphNode(
                'Early builders and Next LMS alumni who launch during our Founding Alumni window receive priority white-glove onboarding guidance inside the Builders Space, zero setup fees, and locked-in $10/mo Creator pricing.',
              ),
            ]),
          },
        ],
      },
      {
        blockType: 'banner',
        style: 'success',
        content: createLexicalContent([
          createParagraphNode(
            'Zero-Risk Start: Every portal begins on the $0 Starter Preview plan with no credit card required. Explore your live site, customize your pages, and connect Square or PayPal at your own pace.',
          ),
        ]),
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

  // ── 6. Join the Angel OS Builders Space ────────────────────────────────────
  {
    slug: 'join-the-angel-os-builders-space',
    title: 'Join the Angel OS Builders Space',
    metaTitle: 'Join the Angel OS Builders Space — Live Community Preview & LEO Greeter',
    metaDescription:
      'Experience Angel OS Spaces firsthand before you build. Browse open preview channels, ask LEO anything, and connect directly with fellow builders.',
    publishedOn: '2026-11-29T17:30:00.000Z',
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
                'Not ready to spin up a portal today? The fastest way to understand why Spaces is our unfair advantage is to walk inside one yourself. Visit /spaces on spacesangels.com right now — even before creating an account, you can browse open preview channels like #welcome, #announcements, and #general and test-drive LEO live.',
              ),
              createHeadingNode('What You Can Do Inside the Builders Space', 'h3'),
              createUnorderedListNode([
                'Browse Public Preview Channels: Read real pinned guides, roadmap dispatches, and open threads without hitting a hard login wall.',
                'Ask LEO Anything Right in the Preview: Use the built-in "Ask LEO — Community Greeter" widget to search our posts, pricing, and architecture docs instantaneously.',
                'Join Free in One Click: Create a free account to reply in threads, open your private LEO DM channel, explore Notes/Tasks/Files surfaces, and drop into live HD LiveKit sessions.',
                'Connect With Fellow Founders: Share what you are building, get direct feedback on your storefront or KDP book, and shape the next sprint of Angel OS.',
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
              heading: 'Every Portal You Launch Gets This Exact Community Engine',
              body: 'When you launch your own portal on Angel OS, your audience gets this same frictionless onboarding loop: public preview channels to build trust, an auto-pinned #welcome thread from LEO, and 1-click Join gates for member-only rooms.',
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

  // ── 7. Creator Storefronts & Zero-Inventory POD Merch ──────────────────────
  {
    slug: 'creator-storefronts-and-zero-inventory-pod-merch',
    title: 'Creator Storefronts & Zero-Inventory Print-on-Demand Merch',
    metaTitle: 'Creator Storefronts & Printful/Printify POD Merch | Angel OS',
    metaDescription:
      'Launch custom hoodies, tees, mugs, and digital downloads directly on your domain with Printful v2 & Printify fulfillment and direct Square/PayPal payouts.',
    publishedOn: '2026-11-29T17:00:00.000Z',
    imageKey: 'mediaMerch',
    buildLayout: (mediaIds) => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Sell Physical Merch & Digital Goods Without Boxes in Your Garage', 'h2'),
              createParagraphNode(
                'Most creators delay launching merchandise because they assume it requires upfront bulk inventory, a $39/month Shopify store, and hours of manual fulfillment. Angel OS builds Model A creator-owned commerce straight into your portal with zero upfront risk.',
              ),
              createParagraphNode(
                'Connect your own Printful (via OAuth 2.0 or Private API Token) or Printify account inside Settings → LEO & Integrations. Your credentials are stored AES-256-GCM encrypted per tenant, and the moment a fan checks out on your storefront, Angel OS automatically builds the vendor payload, dispatches the order to production, and tracks fulfillment status inside Dashboard → Shop & Orders.',
              ),
              createHeadingNode('Four Ways Your Storefront Converts Every Visitor', 'h3'),
              createUnorderedListNode([
                'Public Storefront + Member Perks: Casual viewers can buy a hoodie, mug, or digital PDF without becoming monthly patrons first — while active paid members can unlock exclusive merch drops and discounts.',
                'Direct Dual-Rail Payouts: Accept cards, Apple Pay, and Google Pay via Square alongside PayPal and Venmo — funds settle directly to your account with zero platform escrow.',
                'Digital Downloads & Printable Editions: Sell high-margin PDFs, presets, audio stems, courses, and printable coloring books right alongside physical apparel.',
                'Paid Event Tickets & 1-on-1 Sessions: Use the exact same checkout rail for live workshops, VIP passes, and bookable coaching calls.',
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
              body: 'Every buyer lands in your own portal Contacts and Orders dashboard — never locked inside a third-party marketplace that forbids you from emailing your own customers.',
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

  // ── 8. Sovereign LEO AI, Live Transcript RAG & OAuth 2.1 Remote MCP ────────
  {
    slug: 'sovereign-leo-ai-and-remote-mcp',
    title: 'Sovereign LEO AI, Live Transcript RAG & OAuth 2.1 Remote MCP',
    metaTitle: 'Sovereign LEO AI & OAuth 2.1 Remote MCP | Angel OS',
    metaDescription:
      'Meet LEO 2.0: trained on your live Postgres + pgvector video/post archive and controllable from Antigravity, ChatGPT, or Claude via tenant-pinned OAuth 2.1 Remote MCP.',
    publishedOn: '2026-11-29T16:30:00.000Z',
    imageKey: 'showcaseVideo',
    buildLayout: () => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('An AI Assistant Grounded in Your Actual Archive', 'h2'),
              createParagraphNode(
                'Generic AI chatbots hallucinate because they have never read your work. LEO 2.0 is wired directly into your portal\'s PostgreSQL full-text search (tsvector GIN) and pgvector HNSW vector index. Every published post and timestamped YouTube transcript is chunked and indexed automatically — today LEO searches over 11,480 live transcript chunks across our archival portals, returning verified answers with clickable [MM:SS] deep links straight to the exact second in the video.',
              ),
              createHeadingNode('Edit Any Page, Generate Artwork & Stream Results Live', 'h3'),
              createParagraphNode(
                'For portal owners, LEO is far more than a Q&A bot. Inside your private LEO DM channel (synced across both the brochure floating bubble and /dashboard/spaces), LEO can query your catalog, draft and update pages or posts, inspect and replace page hero images via Google Imagen, and stream newly generated images straight into chat the instant they finish rendering.',
              ),
              createHeadingNode('Sovereign Agent-to-LEO Remote MCP (OAuth 2.1)', 'h3'),
              createUnorderedListNode([
                'Standard Discovery: Publishes RFC 9728 (/.well-known/oauth-protected-resource), RFC 8414 (/.well-known/oauth-authorization-server), and /.well-known/mcp/server.json so Antigravity, ChatGPT Connectors, and Claude Remote MCP connect seamlessly.',
                'Tenant-Pinned Security: Supports OAuth 2.1 PKCE (S256) and scoped aos_live_ Portal API Keys (portal:read, portal:content, portal:admin, portal:provision) with server-side tenant pinning that ignores spoofed headers.',
                'Constitutional Airlock: High-risk or destructive operations require an explicit human-approval click in Settings → Advanced before executing.',
                '1-Click Revocation & Audit Feed: Every external-agent mutation is logged transparently, and any token can be revoked instantaneously.',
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

  // ── 9. Sprint J: KDP & Coloring Book Studio ────────────────────────────────
  {
    slug: 'kdp-coloring-book-studio-angel-os',
    title: 'From Idea to Amazon KDP: Creating & Publishing Coloring Books Inside Angel OS',
    metaTitle: 'Amazon KDP & Coloring Book Studio Inside Angel OS | Sprint J',
    metaDescription:
      'Use LEO Book Architect, Google Imagen line-art generation, and our built-in KDP PDF assembler to publish Amazon KDP paperbacks and printable digital editions.',
    publishedOn: '2026-11-29T16:00:00.000Z',
    imageKey: 'showcaseStore',
    buildLayout: (mediaIds) => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Turn Your Niche Into Print-Ready Books Without External Plugins', 'h2'),
              createParagraphNode(
                'Creators everywhere are discovering Amazon KDP coloring books as a high-margin, evergreen income stream — but building a print-ready book normally means juggling Midjourney, Canva, spine-width calculators, bleed templates, and separate digital storefront tools. Because Angel OS already unites LEO AI, Google Imagen, Cloudflare R2 storage, and direct Square/PayPal checkout, we built the entire KDP & Coloring Book Studio natively right inside Dashboard → Content → Book Studio (KDP).',
              ),
              createHeadingNode('How the 4-Step Angel OS KDP Pipeline Works', 'h3'),
              createUnorderedListNode([
                '1. LEO Book Architect: Pick a proven niche preset (Cozy Cottagecore, Biblical Verses, Old World Architecture, Bold & Easy Animals) or enter your own theme. LEO drafts the title, subtitle, 7 Amazon backend keywords, BISAC categories, back-cover blurb, and unique scene prompts with a locked visual style guide.',
                '2. Pure Line-Art Generator (Google Imagen): Generate crisp, solid black-ink outlines on pure #FFFFFF white backgrounds with zero grayscale shading — ready for colored pencils and alcohol markers — plus full-color paperback front cover artwork.',
                '3. Exact KDP Print-Ready PDF Assembler: Export an 8.625" × 11.25" Interior PDF (8.5" × 11" trim + 0.125" bleed, Title Page, Copyright Page, "This Coloring Book Belongs To" page, and alternating blank reverse pages) alongside a Full-Wrap Cover PDF with exact Amazon spine-width math (pages × 0.002252") and a clean ISBN barcode safe zone.',
                '4. Dual Monetization (Amazon KDP + Your Own Storefront): Download your KDP Upload Pack for kdp.amazon.com AND click "Publish Digital Edition" to list a printable PDF version straight on your own Angel OS Storefront at 96–100% margin.',
              ]),
            ]),
          },
        ],
      },
      ...(mediaIds.showcaseStore != null
        ? [
            {
              blockType: 'mediaText',
              eyebrow: 'Own Both Channels',
              heading: 'Amazon Discovery + Direct Storefront Margin',
              body: 'Use Amazon KDP for organic search discovery and paperback fulfillment, while directing readers inside your book back to your own Angel OS portal, Spaces community, and printable digital bundle.',
              media: mediaIds.showcaseStore,
              aspect: '16/9',
              width: 'split',
              side: 'right',
              playback: 'player',
              ctaLabel: 'Open Book Studio in Dashboard',
              ctaUrl: '/dashboard/kdp-studio',
            },
          ]
        : []),
      {
        blockType: 'cta',
        richText: createLexicalContent([
          createHeadingNode('Draft Your First Coloring Book With LEO Today', 'h2'),
          createParagraphNode(
            'Launch your Angel OS portal free in 60 seconds and start building print-ready KDP books inside Creator Studio.',
          ),
        ]),
        links: [
          {
            link: {
              type: 'custom',
              label: 'Start Free Portal',
              url: '/start',
              appearance: 'default',
            },
          },
          {
            link: {
              type: 'custom',
              label: 'Open KDP Studio',
              url: '/dashboard/kdp-studio',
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
