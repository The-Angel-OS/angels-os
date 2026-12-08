/**
 * Sprint G — Stage 498 Clerk Next.js Video LMS Alumni Contacts & 4-Email Drip
 * POST /api/provision-ops/stage-sprint-g
 *
 * Gated by CRON_SECRET (?key=... or Authorization: Bearer ...) or super_admin.
 * Zero DB migrations: uses existing `contacts`, `sequences`, and `sequence-enrollments`.
 *
 * Always creates/updates the sequence with `isActive: false` (PAUSED) by default
 * so nothing sends until Kenneth reviews a test email and flips it live after
 * the Dec 9 Google Play Closed Testing release is approved.
 *
 * Daily warmup pacing (40 emails/day per tenant) is enforced by `sequence-tick.ts`.
 */
import crypto from 'node:crypto'
import type { PayloadHandler } from 'payload'
import { checkRole, ADMIN_ROLES } from '@/access/utilities'

const SEQUENCE_NAME = 'Sprint G — Nimue Android Beta & Angel OS Builder Drip'

function isAuthorized(req: Parameters<PayloadHandler>[0]): boolean {
  const secret = process.env.CRON_SECRET
  const url = new URL(req.url || '', 'http://localhost')
  const key = url.searchParams.get('key')
  const auth = req.headers?.get?.('authorization') || ''
  if (secret && (key === secret || auth === `Bearer ${secret}`)) return true
  return Boolean(req.user && checkRole(ADMIN_ROLES, req.user))
}

function buildSteps(playOptInUrl: string) {
  const optInLine = playOptInUrl
    ? `<p><strong>Join the Nimue Android Closed Beta (Google Play):</strong> <a href="${playOptInUrl}">${playOptInUrl}</a></p>`
    : `<p><strong>Want to be one of our 12 Android closed-beta testers?</strong> Just reply to this email with your Google Play Gmail address and I will send your 1-tap Play Store opt-in link as soon as our new build clears Google review.</p>`

  return [
    {
      delayHours: 0,
      subject: 'Need 12 Android beta testers for Nimue (open-source Angel OS app)',
      body: `<p>Hey {{name}},</p>
<p>A while back you signed up on the Next.js + Clerk Video LMS I built by hand. That project kept growing and turned into <strong>The Angel OS</strong> (<a href="https://spacesangels.com">spacesangels.com</a>) and its native Android companion app, <strong>Nimue</strong> — a pretty sophisticated multi-tenant app with real-time Spaces chat, voice rooms, LEO AI, camera/receipt sync, Bible Reader 2.0, and a 60fps arcade.</p>
<p>Right now we need <strong>12 active Android beta testers</strong> to clear Google Play's 14-day closed testing gate.</p>
${optInLine}
<p>No pitch and no strings attached: if you like what we built, <strong>the whole thing is open source</strong> — feel free to copy it, fork it, or tear into the code (<a href="https://github.com/The-Angel-OS/angels-os">angels-os</a> · <a href="https://github.com/The-Angel-OS/nimue">nimue</a>), or spin up something free on our site at <a href="https://spacesangels.com/start">spacesangels.com/start</a>. Even if you don't build anything on it, I'd genuinely appreciate it if you'd at least download and try Nimue and let me know what you think.</p>
<p>Thanks for being part of the journey,<br/>Kenneth Courtney<br/>Founder, The Angel OS</p>`,
    },
    {
      delayHours: 72,
      subject: "What's inside Nimue + why we built Angel OS as a project foundation",
      body: `<p>Hey {{name}},</p>
<p>Quick peek at what we're testing in <strong>Nimue Android</strong> right now:</p>
<ul>
  <li><strong>Spaces &amp; Private LEO AI</strong> — real-time channels, voice rooms, and your personal Guardian Angel assistant.</li>
  <li><strong>Snap &amp; Camera Sync</strong> — snap a receipt or photo and Gemini routes receipts to <code>#receipts</code>, photos to <code>#photos</code>, and drafts a blog post in 1 tap.</li>
  <li><strong>Bible Reader 2.0 &amp; Sanctuary Match-3</strong> — offline-friendly reading with on-device voice picker + 60fps arcade.</li>
  <li><strong>Open-source Capacitor + Next.js client</strong> — built cleanly on top of Angel OS Core.</li>
</ul>
<p>If you're spinning up a side project, community, or course next, Angel OS gives you auth, multi-tenant CMS, Spaces chat, Square/PayPal payments, and OAuth 2.1 Remote MCP out of the box so you don't have to hand-code boilerplate again: <a href="https://spacesangels.com/start">Start a free portal →</a></p>
${optInLine}
<p>— Kenneth</p>`,
    },
    {
      delayHours: 168,
      subject: "Quick bump: help us cross Google Play's 12-tester finish line",
      body: `<p>Hey {{name}},</p>
<p>Short follow-up — if you have an Android phone and 2 minutes to install Nimue from Google Play Closed Testing, it genuinely helps us clear Google's 12-tester / 14-day gate and launch publicly.</p>
${optInLine}
<p>Drop into our live Builders Space anytime at <a href="https://spacesangels.com/spaces">spacesangels.com/spaces</a> — I'm in there daily.</p>
<p>— Kenneth</p>`,
    },
    {
      delayHours: 288,
      subject: 'Thank you + Founding Alumni perk on The Angel OS',
      body: `<p>Hey {{name}},</p>
<p>Last note from me on this — huge thank you to everyone from the original Next.js Video LMS who jumped in to test Nimue or sent feedback.</p>
<p>Whenever you're ready to build your next community, storefront, or AI-powered portal (or connect your favorite AI agent over OAuth 2.1 Remote MCP), your free starter portal is always waiting at <a href="https://spacesangels.com/start">spacesangels.com/start</a>. Reply anytime if you'd like Founding Alumni help setting something up.</p>
<p>Never give up, never surrender —<br/>Kenneth Courtney<br/>The Angel OS</p>`,
    },
  ]
}

export const stageSprintGHandler: PayloadHandler = async (req) => {
  if (!isAuthorized(req)) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { payload } = req
  let body: Record<string, unknown> = {}
  try {
    body = (await (req as Request).json()) as Record<string, unknown>
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 })
  }

  const tenantId = Number(body.tenantId || 1)
  const playOptInUrl = typeof body.playOptInUrl === 'string' ? body.playOptInUrl.trim() : ''
  const activate = body.activate === true
  const rawContacts = Array.isArray(body.contacts)
    ? (body.contacts as Array<{ name?: string; email?: string }>)
    : []

  // 1. Upsert the 4-email Sequence (paused by default unless activate=true)
  const existingSeq = await payload.find({
    collection: 'sequences',
    where: {
      and: [
        { tenant: { equals: tenantId } },
        { name: { equals: SEQUENCE_NAME } },
      ],
    },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })

  const steps = buildSteps(playOptInUrl)
  let sequenceId: number | string
  if (existingSeq.docs?.[0]) {
    sequenceId = existingSeq.docs[0].id
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await (payload.update as any)({
      collection: 'sequences',
      id: sequenceId,
      data: {
        steps,
        ...(body.activate !== undefined ? { isActive: activate } : {}),
      },
      overrideAccess: true,
    })
  } else {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const created = await (payload.create as any)({
      collection: 'sequences',
      data: {
        tenant: tenantId,
        name: SEQUENCE_NAME,
        trigger: 'manual',
        isActive: activate,
        stopOnPurchase: false,
        steps,
      },
      overrideAccess: true,
    })
    sequenceId = created.id
  }

  // 2. Upsert contacts & enroll them idempotently
  let contactsCreated = 0
  let contactsExisting = 0
  let enrolledCreated = 0
  let enrolledExisting = 0
  let invalidSkipped = 0

  const seenEmails = new Set<string>()
  const nowIso = new Date().toISOString()

  for (const row of rawContacts) {
    const email = String(row?.email || '').trim().toLowerCase()
    const name = String(row?.name || '').trim() || email.split('@')[0] || 'Builder'
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || seenEmails.has(email)) {
      invalidSkipped++
      continue
    }
    seenEmails.add(email)

    const existingContact = await payload.find({
      collection: 'contacts',
      where: {
        and: [
          { tenant: { equals: tenantId } },
          { email: { equals: email } },
        ],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })

    let contactId: number | string
    if (existingContact.docs?.[0]) {
      contactId = existingContact.docs[0].id
      contactsExisting++
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const created = await (payload.create as any)({
        collection: 'contacts',
        data: {
          tenant: tenantId,
          email,
          name,
          source: 'clerk-lms',
          tags: ['clerk-lms', 'nimue-beta-invite'],
          contactStatus: 'lead',
          unsubscribeToken: crypto.randomBytes(24).toString('hex'),
          notes: 'Imported for Sprint G — Nimue Android Beta & Angel OS Builder Drip',
        },
        overrideAccess: true,
      })
      contactId = created.id
      contactsCreated++
    }

    const existingEnr = await payload.find({
      collection: 'sequence-enrollments',
      where: {
        and: [
          { sequence: { equals: sequenceId } },
          { contact: { equals: contactId } },
        ],
      },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })

    if (existingEnr.docs?.[0]) {
      enrolledExisting++
    } else {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (payload.create as any)({
        collection: 'sequence-enrollments',
        data: {
          tenant: tenantId,
          sequence: sequenceId,
          contact: contactId,
          status: 'active',
          currentStep: 0,
          enrolledAt: nowIso,
          nextSendAt: nowIso,
          sendFailures: 0,
        },
        overrideAccess: true,
      })
      enrolledCreated++
    }
  }

  return Response.json({
    ok: true,
    tenantId,
    sequenceId,
    sequenceName: SEQUENCE_NAME,
    isActive: activate,
    dailyCap: Math.max(1, Number(process.env.SEQUENCE_DAILY_CAP || 40) || 40),
    contactsCreated,
    contactsExisting,
    enrolledCreated,
    enrolledExisting,
    invalidSkipped,
  })
}
