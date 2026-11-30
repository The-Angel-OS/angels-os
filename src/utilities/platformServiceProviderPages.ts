/**
 * Platform "For Service Providers" DNN Page-Tree Seeder (Tenant #1 — spacesangels.com)
 *
 * Implements the true DNN navigation model:
 *  - Creates a real published top-level CMS page `/for-service-providers`
 *  - Creates 4 real published child CMS pages with `parent: forServiceProvidersPage.id`,
 *    `showInNav: true`, and ascending `navOrder` (10, 20, 30, 40)
 *  - `pagesNav.ts` (`injectPagesUnderHome`) automatically nests all 4 child pages under
 *    the `For Service Providers ▾` top-level menu item with ZERO hardcoded Header children.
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
import type { FlagshipPostMediaMap } from './platformFlagshipPosts'

export interface ServiceProviderPageSpec {
  slug: string
  title: string
  navLabel: string
  navOrder: number
  metaTitle: string
  metaDescription: string
  imageKey: keyof FlagshipPostMediaMap
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  buildLayout: (mediaIds: FlagshipPostMediaMap) => any[]
}

export const SERVICE_PROVIDER_PARENT_SPEC: ServiceProviderPageSpec = {
  slug: 'for-service-providers',
  title: 'For Service Providers',
  navLabel: 'For Service Providers',
  navOrder: 20,
  metaTitle: 'Angel OS for Service Providers — Bookings, Direct Payments, Client Spaces & LEO AI',
  metaDescription:
    'Run your service business, coaching academy, ministry, or agency on one sovereign platform with bookings, Square/PayPal checkout, live Spaces, and LEO AI.',
  imageKey: 'showcaseCommunity',
  buildLayout: (mediaIds) => [
    {
      blockType: 'content',
      columns: [
        {
          size: 'full',
          richText: createLexicalContent([
            createHeadingNode('More Than a Website — An Operating System for Service Providers', 'h2'),
            createParagraphNode(
              'Service providers do not need another static brochure site that takes three plugins just to book an appointment. Angel OS gives local businesses, coaches, educators, ministries, and agencies a complete operational portal on day one: custom domain SSL, 1-on-1 scheduling & deposits, direct Square + PayPal checkout, live client Spaces, HD LiveKit conferencing, and LEO AI working 24/7.',
            ),
            createUnorderedListNode([
              'Local & Service Businesses: Replace Squarespace + Acuity + Podium with direct booking, deposits, and customer chat.',
              'Coaches & LMS Educators: Deliver courses, quizzes, cohort Spaces, and paid 1-on-1 sessions without $199/mo Kajabi fees.',
              'Ministries & Nonprofits: Accept direct recurring giving with zero escrow, mirror sermons with searchable transcripts, and host safe small-group Spaces.',
              'Agencies & Studios: Run up to 10 isolated white-label client portals at 0% platform fee ($79/mo Studio) and automate operations over OAuth 2.1 Remote MCP.',
            ]),
          ]),
        },
      ],
    },
    {
      blockType: 'content',
      blockName: 'universal-archetypes',
      columns: [
        {
          size: 'full',
          richText: createLexicalContent([
            createHeadingNode('Built For Every Universe', 'h2'),
            createParagraphNode(
              'Explore tailored capabilities and savings for every service provider archetype.',
            ),
          ]),
        },
      ],
    },
    ...(mediaIds.mediaSpaces != null
      ? [
          {
            blockType: 'mediaText',
            eyebrow: 'Client Spaces & LiveKit Conferencing',
            heading: 'Meet Clients in Gated HD Rooms With Automatic Transcript Archiving',
            body: 'Host consultations, workshops, and client check-ins right inside your own branded Space — with HD adaptive video, live captions, Kanban task boards, shared files, and Notion-style project notes all tied to the same channel.',
            media: mediaIds.mediaSpaces,
            aspect: '16/9',
            width: 'split',
            side: 'right',
            playback: 'player',
            ctaLabel: 'Launch a Service Portal',
            ctaUrl: '/start?archetype=business',
          },
        ]
      : []),
    {
      blockType: 'content',
      blockName: 'why-spaces-comparison',
      columns: [
        {
          size: 'full',
          richText: createLexicalContent([
            createHeadingNode('Angel OS vs. Static Site Builders & Fragmented SaaS', 'h2'),
            createParagraphNode(
              'See why service providers outgrow static AI landing pages on day two.',
            ),
          ]),
        },
      ],
    },
    {
      blockType: 'cta',
      richText: createLexicalContent([
        createHeadingNode('Launch Your Service Provider Portal in 60 Seconds', 'h2'),
        createParagraphNode(
          'Start free at $0 Starter Preview — connect your custom domain, Square/PayPal, and bookings whenever you are ready.',
        ),
      ]),
      links: [
        {
          link: {
            type: 'custom',
            label: 'Start Free Business Portal',
            url: '/start?archetype=business',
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
}

export const SERVICE_PROVIDER_CHILD_SPECS: ServiceProviderPageSpec[] = [
  {
    slug: 'local-service-businesses',
    title: 'Local & Service Businesses',
    navLabel: 'Local & Service Businesses',
    navOrder: 10,
    metaTitle: 'Angel OS for Local & Service Businesses — Bookings, Direct Checkout & LEO Concierge',
    metaDescription:
      'Get a custom-domain website wired to Square/PayPal checkout, 1-on-1 appointment scheduling, customer Spaces, and a 24/7 LEO AI concierge.',
    imageKey: 'showcaseStore',
    buildLayout: (mediaIds) => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Built for Studios, Consultancies, Trades & Local Brands', 'h2'),
              createParagraphNode(
                'Stop paying $200+/month across Squarespace, Acuity, Podium, and Mailchimp. Angel OS unites your custom-domain storefront, booking calendar, direct Square & PayPal deposits, and customer support ticketing under one fast, sovereign portal starting at $10/mo.',
              ),
              createUnorderedListNode([
                'Direct Booking & Availability: Let clients pick open slots, pay booking deposits via Square or PayPal, and receive automatic confirmations.',
                '24/7 LEO AI Concierge: LEO answers pricing, hours, and service questions from your live pages and guides leads straight to your booking page.',
                'Client Spaces & Support Tickets: Track client requests with INC- reference numbers, shared Files, and Kanban task boards.',
                'Zero Platform Lock-In: Bind yourdomain.com with free Cloudflare edge SSL and export your customer list anytime.',
              ]),
            ]),
          },
        ],
      },
      ...(mediaIds.mediaMerch != null
        ? [
            {
              blockType: 'mediaText',
              eyebrow: 'Bookings + Direct Checkout',
              heading: 'Turn Website Visitors Into Booked Appointments Automatically',
              body: 'Funds settle straight into your Square or PayPal account with zero escrow hold, and every client automatically lands in your portal Contacts CRM.',
              media: mediaIds.mediaMerch,
              aspect: '16/9',
              width: 'split',
              side: 'right',
              playback: 'player',
              ctaLabel: 'Launch a Business Portal',
              ctaUrl: '/start?archetype=business',
            },
          ]
        : []),
      {
        blockType: 'cta',
        richText: createLexicalContent([
          createHeadingNode('Claim Your Business Portal Free', 'h2'),
          createParagraphNode('Preview your live portal in 60 seconds with zero upfront cost.'),
        ]),
        links: [
          {
            link: {
              type: 'custom',
              label: 'Start Business Setup',
              url: '/start?archetype=business',
              appearance: 'default',
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'coaches-and-educators',
    title: 'Coaches & LMS Educators',
    navLabel: 'Coaches & LMS Educators',
    navOrder: 20,
    metaTitle: 'Angel OS for Coaches & LMS Educators — Courses, Cohorts, 1-on-1 Bookings & Spaces',
    metaDescription:
      'Born from Next LMS: deliver structured courses, quizzes, paid workshops, 1-on-1 coaching calendars, and cohort Spaces at a fraction of Kajabi.',
    imageKey: 'showcaseCommunity',
    buildLayout: (mediaIds) => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Courses, Coaching & Cohort Community — Without $199/mo SaaS Bloat', 'h2'),
              createParagraphNode(
                'Angel OS evolved directly from Next LMS. Deliver structured lessons, interactive quizzes, member-only resources, 1-on-1 coaching bookings, and vibrant cohort discussion Spaces — all under your own domain starting at $10/mo.',
              ),
              createUnorderedListNode([
                'Built-In Course Player & Quizzes: Publish structured modules gated by membership tiers or one-time enrollment.',
                'Cohort Spaces + HD LiveKit Rooms: Host live office hours and group masterminds with automatic call transcript archiving.',
                'LEO 24/7 Study Assistant: Grounded in your actual curriculum and videos so students get accurate answers anytime.',
                'Paid Events & 1-on-1 Coaching: Sell workshop tickets and bookable private sessions via Square & PayPal.',
              ]),
            ]),
          },
        ],
      },
      ...(mediaIds.mediaSpaces != null
        ? [
            {
              blockType: 'mediaText',
              eyebrow: 'Next LMS Evolution',
              heading: 'Keep Students Engaged Between Lessons',
              body: 'Courses alone have low completion rates. Pairing your curriculum with a living cohort Space, Kanban accountability boards, and LEO Q&A turns passive viewers into thriving graduates.',
              media: mediaIds.mediaSpaces,
              aspect: '16/9',
              width: 'split',
              side: 'left',
              playback: 'player',
              ctaLabel: 'Launch a Coaching Academy',
              ctaUrl: '/start?archetype=coach',
            },
          ]
        : []),
      {
        blockType: 'cta',
        richText: createLexicalContent([
          createHeadingNode('Launch Your Coaching or Academy Portal', 'h2'),
          createParagraphNode('Start free at /start and save $2,400+/year vs Kajabi + Circle + Calendly.'),
        ]),
        links: [
          {
            link: {
              type: 'custom',
              label: 'Start Coaching Setup',
              url: '/start?archetype=coach',
              appearance: 'default',
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'ministries-and-nonprofits',
    title: 'Ministries & Nonprofits',
    navLabel: 'Ministries & Nonprofits',
    navOrder: 30,
    metaTitle: 'Angel OS for Ministries & Nonprofits — Sermons, Giving & Safe Community Spaces',
    metaDescription:
      'Mirror YouTube messages with searchable transcripts, accept direct Square/PayPal giving with zero escrow, and host algorithm-free small-group Spaces.',
    imageKey: 'mediaSpaces',
    buildLayout: () => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Unite Sermons, Direct Giving & Small-Group Fellowship', 'h2'),
              createParagraphNode(
                'Already proven live on Clearwater Cruisin\' Ministries (1,506 mirrored YouTube videos and 4,539 indexed transcript chunks), Angel OS gives churches, ministries, and nonprofits a safe, sovereign home free from social-media algorithms.',
              ),
              createUnorderedListNode([
                'Direct Giving & Recurring Supporters: Accept donations directly via Square and PayPal with zero escrow holds.',
                'Searchable Sermon Archive + LEO: Members can search years of messages and jump straight to exact [MM:SS] timestamps.',
                'Safe Small-Group Spaces: Organize prayer channels, announcements, events, and live voice fellowship rooms.',
                '100% Data Ownership: Your congregation roster and archive always belong to your ministry.',
              ]),
            ]),
          },
        ],
      },
      {
        blockType: 'cta',
        richText: createLexicalContent([
          createHeadingNode('Launch Your Ministry Portal Free', 'h2'),
          createParagraphNode('Auto-import your YouTube channel and stand up your giving & community hub in 60 seconds.'),
        ]),
        links: [
          {
            link: {
              type: 'custom',
              label: 'Start Ministry Setup',
              url: '/start?archetype=ministry',
              appearance: 'default',
            },
          },
        ],
      },
    ],
  },
  {
    slug: 'agencies-and-studios',
    title: 'Agencies & Studios',
    navLabel: 'Agencies & Studios',
    navOrder: 40,
    metaTitle: 'Angel OS for Agencies & Studios — 10 White-Label Portals, 0% Fee & OAuth 2.1 MCP',
    metaDescription:
      'Spin up client portals in 60 seconds with 0% platform fees on the $79/mo Studio plan and automate client operations via OAuth 2.1 Remote MCP.',
    imageKey: 'showcaseVideo',
    buildLayout: () => [
      {
        blockType: 'content',
        columns: [
          {
            size: 'full',
            richText: createLexicalContent([
              createHeadingNode('Spin Up Sovereign Client Portals in 60 Seconds — Managed Over Remote MCP', 'h2'),
              createParagraphNode(
                'Stop rebuilding auth, payments, CMS blocks, and community chat from scratch for every client retainer. Our $79/mo Studio plan gives agencies up to 10 isolated multi-tenant portals, 0% platform fee, white-label footer removal, custom domains, and full OAuth 2.1 Remote MCP automation.',
              ),
              createUnorderedListNode([
                '10 Isolated Portals at 0% Platform Fee: Keep 100% of your client retainers and commerce margins.',
                'DNN Page-Tree & Reusable Payload CMS Blocks: Clients can edit visually in Admin while your AI agents manage pages cleanly over MCP.',
                'Sovereign Remote MCP + Constitutional Airlock: Connect Antigravity, ChatGPT, or Claude with scoped aos_live_ keys, tenant pinning, and 1-click revocation.',
                'Built-In Incident Ticketing & Client Spaces: Run client communication, Kanban tasks, and support queues inside the exact same platform.',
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
              createHeadingNode('Agent-Native Operations With LEO & Remote MCP', 'h2'),
              createParagraphNode(
                'Automate client content, hero artwork, and portal provisioning over standard OAuth 2.1 Remote MCP.',
              ),
            ]),
          },
        ],
      },
      {
        blockType: 'cta',
        richText: createLexicalContent([
          createHeadingNode('Launch Your Agency Studio', 'h2'),
          createParagraphNode('Start free and scale to 10 white-label client portals at 0% fee.'),
        ]),
        links: [
          {
            link: {
              type: 'custom',
              label: 'Start Studio Setup',
              url: '/start?archetype=agency&plan=studio',
              appearance: 'default',
            },
          },
        ],
      },
    ],
  },
]

async function upsertPage(
  payload: Payload,
  tenantId: number | string,
  spec: ServiceProviderPageSpec,
  mediaIds: FlagshipPostMediaMap,
  parentId?: number | string | null,
): Promise<{ id: number | string; action: 'created' | 'updated' }> {
  const existing = await payload.find({
    collection: 'pages',
    where: { and: [{ slug: { equals: spec.slug } }, { tenant: { equals: tenantId } }] },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })

  const heroMediaId = mediaIds[spec.imageKey] ?? mediaIds.showcaseCommunity ?? null
  const data = {
    title: spec.title,
    slug: spec.slug,
    navLabel: spec.navLabel,
    navOrder: spec.navOrder,
    showInNav: true,
    access: 'public' as const,
    tenant: tenantId as never,
    _status: 'published' as const,
    ...(parentId != null ? { parent: parentId as never } : { parent: null as never }),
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

  let id: number | string
  let action: 'created' | 'updated'
  if (existing.docs?.[0]) {
    await payload.update({
      collection: 'pages',
      id: existing.docs[0].id,
      data: data as never,
      overrideAccess: true,
    })
    id = existing.docs[0].id
    action = 'updated'
  } else {
    const created = await payload.create({
      collection: 'pages',
      data: data as never,
      overrideAccess: true,
    })
    id = created.id
    action = 'created'
  }

  try {
    revalidatePath(`/${spec.slug}`)
    revalidatePath(`/en/${spec.slug}`)
  } catch {
    /* non-fatal */
  }

  return { id, action }
}

export async function syncPlatformServiceProviderPages(
  payload: Payload,
  platformTenantId: number | string,
  mediaIds: FlagshipPostMediaMap,
): Promise<{
  parentId: number | string
  created: string[]
  updated: string[]
}> {
  const created: string[] = []
  const updated: string[] = []

  const parentRes = await upsertPage(
    payload,
    platformTenantId,
    SERVICE_PROVIDER_PARENT_SPEC,
    mediaIds,
    null,
  )
  if (parentRes.action === 'created') created.push(SERVICE_PROVIDER_PARENT_SPEC.slug)
  else updated.push(SERVICE_PROVIDER_PARENT_SPEC.slug)

  for (const child of SERVICE_PROVIDER_CHILD_SPECS) {
    const childRes = await upsertPage(payload, platformTenantId, child, mediaIds, parentRes.id)
    if (childRes.action === 'created') created.push(child.slug)
    else updated.push(child.slug)
  }

  try {
    revalidatePath('/')
    revalidatePath('/en')
  } catch {
    /* non-fatal */
  }

  return { parentId: parentRes.id, created, updated }
}
