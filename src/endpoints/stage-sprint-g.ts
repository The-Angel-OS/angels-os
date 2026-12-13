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
  const effectivePlayUrl = playOptInUrl || 'https://play.google.com/apps/testing/com.angels.nimue'
  const ctaButton = `<div style="margin:24px 0;">
  <a href="${effectivePlayUrl}" style="display:inline-block;padding:13px 24px;border-radius:999px;background:#f5a623;color:#0a0a14;font-weight:700;font-size:15px;text-decoration:none;letter-spacing:0.02em;">Join Nimue Closed Beta on Google Play →</a>
</div>`

  return [
    {
      delayHours: 0,
      subject: 'Need 12 Android testers for Nimue (open-source Next.js + Capacitor companion)',
      body: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;color:#1f2937;line-height:1.6;font-size:15px;">
<p>Hey {{name}},</p>
<p>A while back you signed up on the Next.js + Clerk Video LMS I built by hand. That project kept evolving and turned into <strong>The Angel OS</strong> (<a href="https://spacesangels.com" style="color:#0ea5e9;text-decoration:none;">spacesangels.com</a>) and its now-public, MIT-licensed Android companion app, <strong>Nimue</strong>.</p>
<p>Right now we need <strong>12 active Android beta testers</strong> to clear Google Play's 14-day closed testing gate — and your Google email is already pre-authorized on our tester list.</p>
${ctaButton}
<div style="margin:20px 0;padding:18px 20px;border-radius:12px;background:#0f172a;color:#e2e8f0;border-left:5px solid #f5a623;">
  <div style="font-size:12px;font-weight:700;letter-spacing:0.14em;color:#f5a623;text-transform:uppercase;margin-bottom:10px;">What's Inside Nimue (MIT Open Source)</div>
  <ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.65;color:#cbd5e1;">
    <li><strong style="color:#f8fafc;">4K On-Device Media3 Video Stitcher</strong> — stitch clips natively on Android with zero cloud render bills.</li>
    <li><strong style="color:#f8fafc;">5-Tab LCARS Applet Strip &amp; SQLite Switchboard</strong> — streaming LEO AI voice/text, 1-tap Spaces channels, LiveKit voice/video, and a customizable SQLite home menu.</li>
    <li><strong style="color:#f8fafc;">Gotify-Free Instant Owner Alerts</strong> — native Android notifications for visitor handoffs &amp; portal ops with zero third-party push servers.</li>
    <li><strong style="color:#f8fafc;">Snap &amp; Camera Auto-Sync + OCR</strong> — snap receipts or handwritten notes and Gemini Vision transcribes them straight into <code>#receipts</code> / <code>#photos</code>.</li>
    <li><strong style="color:#f8fafc;">Full Multi-Tenant Stack</strong> — Next.js 16 + Payload CMS + Postgres/pgvector RAG + Stripe/Square + OAuth 2.1 Remote MCP.</li>
  </ul>
</div>
<p><strong>No pitch, no strings attached:</strong> the entire stack is open source — feel free to fork it, tear into the code (<a href="https://github.com/The-Angel-OS/nimue" style="color:#0ea5e9;">github.com/The-Angel-OS/nimue</a> · <a href="https://github.com/The-Angel-OS/angels-os" style="color:#0ea5e9;">angels-os</a>), or spin up your own free portal in 60 seconds at <a href="https://spacesangels.com/start" style="color:#0ea5e9;">spacesangels.com/start</a>. Even if you just install Nimue and kick the tires for a minute, I'd genuinely appreciate it — hit reply anytime with feedback!</p>
<p>Thanks for being part of the journey,<br/><strong>Kenneth Courtney</strong><br/><span style="color:#64748b;font-size:13px;">Founder, The Angel OS · spacesangels.com</span></p>
</div>`,
    },
    {
      delayHours: 72,
      subject: "Quick peek under Nimue's hood (4K on-device stitching + SQLite Switchboard)",
      body: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;color:#1f2937;line-height:1.6;font-size:15px;">
<p>Hey {{name}},</p>
<p>A few builders asked what's actually running inside <strong>Nimue</strong> and <strong>Angel OS Core</strong> — here's the quick architecture tour:</p>
<div style="margin:18px 0;padding:16px 20px;border-radius:12px;background:#0f172a;color:#e2e8f0;border-left:5px solid #22cc88;">
  <ul style="margin:0;padding-left:18px;font-size:14px;line-height:1.65;color:#cbd5e1;">
    <li><strong style="color:#f8fafc;">Native-First Capacitor + Next.js 16:</strong> Static-exported UI backed by native Android Media3 4K stitching, local SQLite Switchboard, and native Google OAuth.</li>
    <li><strong style="color:#f8fafc;">Zero-Boilerplate Multi-Tenant Core:</strong> Auth, Spaces chat, LiveKit voice/video, Stripe/Square commerce, 21-language YouTube Auto-Dub SEO, and OAuth 2.1 Remote MCP out of the box.</li>
    <li><strong style="color:#f8fafc;">LEO Co-Pilot:</strong> Sees the live page you're editing, builds galleries from your synced phone photos, and reverts revisions conversationally.</li>
  </ul>
</div>
<p>If you haven't grabbed the Closed Beta yet, a quick install helps us cross Google Play's 12-tester / 14-day finish line:</p>
${ctaButton}
<p>Repo: <a href="https://github.com/The-Angel-OS/nimue" style="color:#0ea5e9;">github.com/The-Angel-OS/nimue</a> · Free portal: <a href="https://spacesangels.com/start" style="color:#0ea5e9;">spacesangels.com/start</a></p>
<p>— Kenneth</p>
</div>`,
    },
    {
      delayHours: 168,
      subject: "Quick bump: help us cross Google Play's 12-tester finish line",
      body: `<p>Hey {{name}},</p>
<p>Short follow-up — if you have an Android phone and 2 minutes to install Nimue from Google Play Closed Testing, it genuinely helps us clear Google's 12-tester / 14-day gate and launch publicly.</p>
${ctaButton}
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
  const pruneEmails = Array.isArray(body.pruneEmails)
    ? (body.pruneEmails as unknown[])
        .map((e) => String(e || '').trim().toLowerCase())
        .filter(Boolean)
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

  // 3. Permanently prune Play-rejected / invalid addresses from sequence-enrollments + contacts
  let prunedContacts = 0
  let prunedEnrollments = 0
  for (const rawEmail of pruneEmails) {
    const found = await payload.find({
      collection: 'contacts',
      where: {
        and: [
          { tenant: { equals: tenantId } },
          { email: { equals: rawEmail } },
        ],
      },
      limit: 10,
      depth: 0,
      overrideAccess: true,
    })
    for (const c of found.docs || []) {
      const enrs = await payload.find({
        collection: 'sequence-enrollments',
        where: {
          and: [
            { sequence: { equals: sequenceId } },
            { contact: { equals: c.id } },
          ],
        },
        limit: 20,
        depth: 0,
        overrideAccess: true,
      })
      for (const e of enrs.docs || []) {
        await payload.delete({ collection: 'sequence-enrollments', id: e.id, overrideAccess: true })
        prunedEnrollments++
      }
      await payload.delete({ collection: 'contacts', id: c.id, overrideAccess: true })
      prunedContacts++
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
    prunedContacts,
    prunedEnrollments,
  })
}
