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
