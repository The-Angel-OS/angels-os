/**
 * Spaces Email Notification Preferences & Daily/Weekly Digest Cron Endpoints.
 *
 *   GET  /api/spaces-ops/email-prefs?spaceId=<id>  — current user's email mode for a space
 *   POST /api/spaces-ops/email-prefs               — update email mode (off|mentions|all|digest)
 *   GET  /api/spaces-ops/digest-cron               — CRON_SECRET-gated Guardian Angel Spaces Digest
 */
import type { PayloadHandler, PayloadRequest } from 'payload'

import { resolveEmailSender } from '@/utilities/resolveEmailSender'
import { getServerSideURL } from '@/utilities/getURL'
import {
  buildSpacesDigestHtml,
  getUserSpaceEmailPref,
  isValidSpaceEmailMode,
  parseSpaceEmailPref,
  setUserSpaceEmailPref,
  type DigestMessageItem,
} from '@/utilities/spacesNotifications'

function extractMessageText(content: unknown): string {
  if (typeof content === 'string') return content
  if (content && typeof content === 'object') {
    const rec = content as Record<string, unknown>
    if (typeof rec.text === 'string') return rec.text
  }
  return ''
}

export const spaceEmailPrefsGetHandler: PayloadHandler = async (req: PayloadRequest) => {
  if (!req.user?.id) {
    return Response.json({ message: 'Authentication required.' }, { status: 401 })
  }
  const url = new URL(req.url || 'http://localhost/api/spaces-ops/email-prefs')
  const spaceId = url.searchParams.get('spaceId')?.trim()
  if (!spaceId) {
    return Response.json({ message: 'Missing required query parameter: spaceId' }, { status: 400 })
  }
  const pref = await getUserSpaceEmailPref(req.payload, spaceId, req.user.id)
  return Response.json({ ok: true, spaceId, ...pref })
}

export const spaceEmailPrefsPostHandler: PayloadHandler = async (req: PayloadRequest) => {
  if (!req.user?.id) {
    return Response.json({ message: 'Authentication required.' }, { status: 401 })
  }
  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON body.' }, { status: 400 })
  }
  const spaceId = body.spaceId != null ? String(body.spaceId).trim() : ''
  if (!spaceId) {
    return Response.json({ message: 'Missing required field: spaceId' }, { status: 400 })
  }
  if (!isValidSpaceEmailMode(body.mode)) {
    return Response.json(
      { message: 'Invalid mode. Must be one of: off, mentions, all, digest.' },
      { status: 400 },
    )
  }

  let tenantId: number | string = 1
  try {
    const spaceDoc = await req.payload.findByID({
      collection: 'spaces',
      id: Number(spaceId) || (spaceId as unknown as number),
      depth: 0,
      overrideAccess: true,
    })
    const rawTenant = (spaceDoc as { tenant?: { id?: number | string } | number | string })?.tenant
    tenantId =
      typeof rawTenant === 'object' && rawTenant?.id != null
        ? rawTenant.id
        : (rawTenant as number | string) ?? 1
  } catch {
    return Response.json({ message: `Space ${spaceId} not found.` }, { status: 404 })
  }

  const saved = await setUserSpaceEmailPref(req.payload, {
    spaceId,
    tenantId,
    userId: req.user.id,
    mode: body.mode,
  })
  return Response.json({ ok: true, spaceId, ...saved })
}

export const spacesDigestCronHandler: PayloadHandler = async (req: PayloadRequest) => {
  const cronSecret = process.env.CRON_SECRET
  const authHeader = req.headers.get('authorization') || ''
  const url = new URL(req.url || 'http://localhost/api/spaces-ops/digest-cron')
  const keyParam = url.searchParams.get('key') || ''
  if (
    cronSecret &&
    authHeader !== `Bearer ${cronSecret}` &&
    keyParam !== cronSecret &&
    req.headers.get('x-cron-secret') !== cronSecret
  ) {
    return Response.json({ message: 'Unauthorized cron trigger.' }, { status: 401 })
  }

  // Pull all SpaceEmailPrefs rows from `settings` collection (zero schema migrations)
  const settingsRes = await req.payload.find({
    collection: 'settings',
    where: { entityName: { equals: 'SpaceEmailPrefs' } },
    limit: 500,
    depth: 0,
    overrideAccess: true,
  })

  // Group digest-opted subscriptions by userId
  const userSubs = new Map<
    string,
    Array<{ spaceId: string; tenantId: number | string; lastDigestAt: string | null }>
  >()

  for (const row of settingsRes.docs || []) {
    const doc = row as unknown as {
      entityId?: string
      settingName?: string
      settingValue?: string
      tenant?: number | string | { id?: number | string }
    }
    if (!doc.entityId || !doc.settingName?.startsWith('user:')) continue
    const pref = parseSpaceEmailPref(doc.settingValue)
    if (pref.mode !== 'digest') continue
    const userId = doc.settingName.slice('user:'.length)
    const tenantId =
      typeof doc.tenant === 'object' && doc.tenant?.id != null
        ? doc.tenant.id
        : (doc.tenant as number | string) ?? 1
    const list = userSubs.get(userId) || []
    list.push({ spaceId: doc.entityId, tenantId, lastDigestAt: pref.lastDigestAt ?? null })
    userSubs.set(userId, list)
  }

  if (userSubs.size === 0) {
    return Response.json({
      ok: true,
      subscribers: 0,
      digestsSent: 0,
      summary: 'No Spaces digest subscribers yet.',
    })
  }

  const baseUrl = getServerSideURL()
  const fallbackSince = new Date(Date.now() - 24 * 3600_000).toISOString()
  let digestsSent = 0
  let skippedEmpty = 0

  for (const [userId, subs] of userSubs.entries()) {
    let userDoc: { email?: string; name?: string } | null = null
    try {
      userDoc = (await req.payload.findByID({
        collection: 'users',
        id: Number(userId) || (userId as unknown as number),
        depth: 0,
        overrideAccess: true,
      })) as unknown as { email?: string; name?: string }
    } catch {
      continue
    }
    if (!userDoc?.email) continue

    const items: DigestMessageItem[] = []
    for (const sub of subs) {
      const since = sub.lastDigestAt || fallbackSince
      let spaceName = `Space #${sub.spaceId}`
      try {
        const sp = await req.payload.findByID({
          collection: 'spaces',
          id: Number(sub.spaceId) || (sub.spaceId as unknown as number),
          depth: 0,
          overrideAccess: true,
        })
        if (sp && typeof (sp as { name?: string }).name === 'string') {
          spaceName = (sp as { name: string }).name
        }
      } catch {
        continue
      }

      const msgs = await req.payload.find({
        collection: 'messages',
        where: {
          and: [
            { space: { equals: Number(sub.spaceId) || sub.spaceId } },
            { createdAt: { greater_than: since } },
          ],
        },
        sort: '-createdAt',
        limit: 25,
        depth: 1,
        overrideAccess: true,
      })

      for (const m of msgs.docs || []) {
        const msg = m as unknown as {
          channel?: string
          content?: unknown
          author?: { id?: number | string; name?: string; email?: string } | number | string
          createdAt?: string
        }
        const channelSlug = msg.channel || 'general'
        if (channelSlug.startsWith('dm-')) continue
        const authorObj = typeof msg.author === 'object' ? msg.author : null
        if (authorObj?.id != null && String(authorObj.id) === userId) continue
        const text = extractMessageText(msg.content).trim()
        if (!text) continue
        items.push({
          spaceId: sub.spaceId,
          spaceName,
          channelSlug,
          authorName: authorObj?.name || authorObj?.email?.split('@')[0] || 'Member',
          text,
          createdAt: msg.createdAt || new Date().toISOString(),
        })
      }
    }

    if (items.length === 0) {
      skippedEmpty++
      continue
    }

    try {
      const sender = await resolveEmailSender(req.payload, subs[0]?.tenantId ?? 1)
      const { subject, html, text } = buildSpacesDigestHtml({
        userName: userDoc.name || userDoc.email.split('@')[0] || 'Friend',
        items,
        baseUrl,
      })
      await sender.sendEmail({ to: userDoc.email, subject, html, text })
      digestsSent++

      const nowIso = new Date().toISOString()
      for (const sub of subs) {
        await setUserSpaceEmailPref(req.payload, {
          spaceId: sub.spaceId,
          tenantId: sub.tenantId,
          userId,
          mode: 'digest',
          lastDigestAt: nowIso,
        })
      }
    } catch (err) {
      console.warn('[spaces-digest] failed for user', userId, err instanceof Error ? err.message : err)
    }
  }

  return Response.json({
    ok: true,
    subscribers: userSubs.size,
    digestsSent,
    skippedEmpty,
    summary: `Sent ${digestsSent} Spaces digest(s) (${skippedEmpty} quiet).`,
  })
}
