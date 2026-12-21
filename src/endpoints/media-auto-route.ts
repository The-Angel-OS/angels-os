import { syncDestination } from '../services/myNimue'
import { verifyTarget, isSyncChannel, sourceEvidence } from '../services/portalDirectory'
/**
 * POST /api/media-ops/auto-route
 *
 * Smart Camera Auto-Sync router for Nimue & web uploads.
 * Given an uploaded Media doc (already stored in R2 via /api/media-ops/r2-register):
 *   1. Verifies the caller is authenticated and authorized to post to the target portal.
 *   2. Optionally runs Gemini Flash Vision to classify the photo:
 *        - receipt | fuel_pump | odometer | cdl_doc → routed to `#receipts` (auto-created if missing)
 *        - photo (everyday / scenic / travel)       → routed to `#media` (auto-created if missing)
 *   3. Extracts structured fields (vendor, total, gallons, pricePerGallon, odometerMiles, date, state)
 *      and posts the photo + clean summary directly into the target channel.
 *   4. Fail-soft: if Gemini is unavailable or times out, routes safely to `#media` so no photo is lost.
 */
import type { Payload, PayloadHandler } from 'payload'
import { canManagePortal } from '@/utilities/canManagePortal'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'
import { applyRateLimit } from '@/utilities/apiRateLimiter'
import { consumeAiVisionQuota } from '@/utilities/mediaQuotas'

export type AutoRouteKind = 'receipt' | 'fuel_pump' | 'odometer' | 'cdl_doc' | 'handwritten_note' | 'screenshot' | 'photo'

export interface ReceiptLineItem {
  item: string
  qty?: string
  price?: string
}

export interface TriageResult {
  kind: AutoRouteKind
  title: string
  caption: string
  /** Complete verbatim OCR transcription of all visible text in the image */
  fullText?: string
  extracted?: {
    vendor?: string
    date?: string
    time?: string
    total?: string
    subtotal?: string
    tax?: string
    paymentMethod?: string
    receiptNumber?: string
    address?: string
    phone?: string
    gallons?: string
    pricePerGallon?: string
    odometerMiles?: string
    state?: string
    category?: string
    lineItems?: ReceiptLineItem[]
  }
}

const RECEIPT_KINDS = new Set<AutoRouteKind>(['receipt', 'fuel_pump', 'odometer', 'cdl_doc'])

async function classifyImageWithGemini(imageUrl: string, mimeType: string): Promise<TriageResult | null> {
  const apiKey = process.env.GOOGLE_AI_API_KEY
  if (!apiKey || !imageUrl || !mimeType.startsWith('image/')) return null

  try {
    const imgRes = await fetch(imageUrl, { signal: AbortSignal.timeout(12_000) })
    if (!imgRes.ok) return null
    const buf = Buffer.from(await imgRes.arrayBuffer())
    // Skip huge raw files (>8 MB) to keep latency low
    if (buf.byteLength === 0 || buf.byteLength > 8 * 1024 * 1024) return null
    const base64 = buf.toString('base64')

    const model = process.env.GEMINI_VISION_MODEL || process.env.GOOGLE_MODEL || 'gemini-flash-latest'
    const prompt = `Analyze and classify this mobile camera photo and return STRICT JSON only (no markdown fences):
{
  "kind": "receipt" | "fuel_pump" | "odometer" | "cdl_doc" | "handwritten_note" | "photo",
  "title": "short 3-7 word title",
  "caption": "1 concise sentence describing what is shown",
  "fullText": "COMPLETE verbatim transcription of EVERY visible word, number, handwritten line, shopping list item, checklist, sign, label, receipt line item, quantity, price, subtotal, tax, total, date/time, store address, phone number, receipt/invoice/order number, barcode/SKU, payment method, or pump reading in reading order, preserving line breaks with \\n. Empty string ONLY if there is genuinely zero readable text anywhere in the image.",
  "extracted": {
    "vendor": "store or fuel station name if visible",
    "date": "YYYY-MM-DD if visible",
    "time": "time if visible",
    "total": "$XX.XX if visible",
    "subtotal": "$XX.XX if visible",
    "tax": "$XX.XX if visible",
    "paymentMethod": "card type/last4 or cash if visible",
    "receiptNumber": "receipt, transaction, invoice, or order number if visible",
    "address": "store/location address if visible",
    "phone": "phone number if visible",
    "gallons": "XX.XXX gal if fuel pump/receipt",
    "pricePerGallon": "$X.XXX/gal if visible",
    "odometerMiles": "integer mileage if dashboard odometer",
    "state": "2-letter US state if visible",
    "category": "Fuel | Groceries | Dining | Maintenance | Lodging | Supplies | Mileage | CDL | Travel | Shopping | Personal",
    "lineItems": [{ "item": "item name", "qty": "1", "price": "$X.XX" }]
  }
}
Rules:
- ALWAYS transcribe ALL readable text verbatim into "fullText" — including handwritten shopping lists, notebooks, whiteboards, signs, product labels, and receipts. NEVER summarize or skip lines.
- Use "handwritten_note" for handwritten shopping lists, to-do lists, sticky notes, notebooks, or whiteboard notes.
- Use "receipt" for store/restaurant/fuel/hotel paper or screen receipts and invoices — and populate "extracted.lineItems" with every purchased item and price for spending analytics.
- Use "fuel_pump" for gas/diesel pump displays showing gallons and dollar amount.
- Use "odometer" for vehicle dashboard odometer / trip meter photos.
- Use "cdl_doc" for bills of lading (BOL), scale tickets, logbooks, or DOT/CDL inspection sheets.
- Use "photo" for all normal photography (scenery, people, pets, vehicles, travel moments), STILL extracting any visible sign/text into "fullText".
- Omit any keys in "extracted" that are not clearly visible.`

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inline_data: { mime_type: mimeType, data: base64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 4096,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(30_000),
      },
    )
    if (!geminiRes.ok) return null
    const json = (await geminiRes.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
    }
    const text = json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim()
    if (!text) return null
    const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim()
    const parsed = JSON.parse(cleaned) as Partial<TriageResult>
    const validKinds: AutoRouteKind[] = [
      'receipt',
      'fuel_pump',
      'odometer',
      'cdl_doc',
      'handwritten_note',
      'photo',
    ]
    const kind: AutoRouteKind = validKinds.includes(parsed.kind as AutoRouteKind)
      ? (parsed.kind as AutoRouteKind)
      : 'photo'
    return {
      kind,
      title: String(parsed.title || (kind === 'photo' ? 'Camera Photo' : 'Receipt / Log')).slice(0, 120),
      caption: String(parsed.caption || '').slice(0, 300),
      fullText: typeof parsed.fullText === 'string' && parsed.fullText.trim() ? parsed.fullText.trim() : undefined,
      extracted: parsed.extracted && typeof parsed.extracted === 'object' ? parsed.extracted : undefined,
    }
  } catch {
    return null
  }
}

async function ensureTargetChannel(
  payload: Payload,
  opts: { tenantId: number | string; fallbackSpaceId: number | string; slug: string; name: string; description: string },
): Promise<{ spaceId: number | string; slug: string }> {
  // 1. Look across ALL Spaces in this tenant first so we reuse existing channels
  //    (e.g. #media in AI Bus, #receipts in Community) instead of creating duplicates.
  const existing = await payload.find({
    collection: 'channels' as any,
    where: {
      and: [
        { tenant: { equals: Number(opts.tenantId) } },
        { slug: { equals: opts.slug } },
        { space: { equals: Number(opts.fallbackSpaceId) } },
      ],
    },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  const found = existing.docs?.[0] as { space?: number | string | { id: number | string } } | undefined
  if (found?.space != null) {
    const resolvedSpaceId =
      typeof found.space === 'object' ? found.space.id : found.space
    return { spaceId: resolvedSpaceId, slug: opts.slug }
  }

  await payload.create({
    collection: 'channels' as any,
    data: {
      name: opts.name,
      slug: opts.slug,
      description: opts.description,
      type: 'general',
      space: Number(opts.fallbackSpaceId),
      tenant: Number(opts.tenantId),
    } as never,
    overrideAccess: true,
  })
  return { spaceId: opts.fallbackSpaceId, slug: opts.slug }
}

function formatMessageMarkdown(triage: TriageResult, deviceLabel?: string): string {
  const badge: Record<AutoRouteKind, string> = {
    receipt: '🧾 **Receipt**',
    fuel_pump: '⛽ **Fuel Pump**',
    odometer: '🛣️ **Odometer**',
    cdl_doc: '🚛 **CDL / Logistics Doc**',
    handwritten_note: '📝 **Handwritten Note / List**',
    screenshot: '📱 **Screenshot**',
    photo: '📷 **Photo**',
  }
  const lines: string[] = [`${badge[triage.kind]} — ${triage.title}`]
  if (triage.caption) lines.push(triage.caption)
  const ex = triage.extracted
  if (ex) {
    const kv: string[] = []
    if (ex.vendor) kv.push(`**Vendor:** ${ex.vendor}`)
    if (ex.total) kv.push(`**Total:** ${ex.total}`)
    if (ex.subtotal) kv.push(`**Subtotal:** ${ex.subtotal}`)
    if (ex.tax) kv.push(`**Tax:** ${ex.tax}`)
    if (ex.gallons) kv.push(`**Gallons:** ${ex.gallons}`)
    if (ex.pricePerGallon) kv.push(`**Rate:** ${ex.pricePerGallon}`)
    if (ex.odometerMiles) kv.push(`**Odometer:** ${ex.odometerMiles} mi`)
    if (ex.date) kv.push(`**Date:** ${ex.date}${ex.time ? ` ${ex.time}` : ''}`)
    if (ex.paymentMethod) kv.push(`**Payment:** ${ex.paymentMethod}`)
    if (ex.receiptNumber) kv.push(`**Ref #:** ${ex.receiptNumber}`)
    if (ex.address) kv.push(`**Address:** ${ex.address}`)
    if (ex.phone) kv.push(`**Phone:** ${ex.phone}`)
    if (ex.state) kv.push(`**State:** ${ex.state}`)
    if (ex.category) kv.push(`**Category:** ${ex.category}`)
    if (kv.length) lines.push(kv.join(' · '))
    if (Array.isArray(ex.lineItems) && ex.lineItems.length > 0) {
      const itemLines = ex.lineItems
        .slice(0, 40)
        .filter((li) => li && typeof li.item === 'string' && li.item.trim())
        .map((li) => {
          const qty = li.qty ? `${li.qty}× ` : ''
          const price = li.price ? ` — ${li.price}` : ''
          return `- ${qty}${li.item.trim()}${price}`
        })
      if (itemLines.length) lines.push('', '**Line Items:**', ...itemLines)
    }
  }
  if (triage.fullText) {
    lines.push('', '**Extracted Text:**', '```text', triage.fullText, '```')
  }
  if (deviceLabel) lines.push(`_Synced from ${deviceLabel}_`)
  return lines.join('\n')
}

export const mediaAutoRouteHandler: PayloadHandler = async (req) => {
  const { payload, headers } = req
  const { user } = await payload.auth({ headers })
  if (!user) return Response.json({ ok: false, error: 'Not authenticated' }, { status: 401 })

  const rateLimited = applyRateLimit(req, 'default')
  if (rateLimited) return rateLimited

  let body: Record<string, unknown> = {}
  try {
    body = (req.data as Record<string, unknown>) ?? ((await (req as unknown as Request).json()) as Record<string, unknown>)
  } catch {
    return Response.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 })
  }

  if (!(await verifyTarget(payload, Number(user.id), Number(body.tenantId))))
    return Response.json({ error: 'Select your own portal.' }, { status: 403 })

  const mediaId = body.mediaId
  if (!mediaId) {
    return Response.json({ ok: false, error: 'mediaId is required' }, { status: 400 })
  }

  const { tenantId: headerTenantId } = await resolveTenantFromHeaders().catch(() => ({ tenantId: 1 }))
  const rawTenantId = body.tenantId ?? headerTenantId ?? 1
  const tenantId: number | string =
    typeof rawTenantId === 'number' || typeof rawTenantId === 'string' ? rawTenantId : 1

  const allowed = await canManagePortal(payload, user, tenantId)
  if (!allowed) {
    return Response.json(
      { ok: false, error: 'Portal owner/manager standing required for camera auto-sync.' },
      { status: 403 },
    )
  }

  // Load media doc
  let mediaDoc: any = null
  try {
    mediaDoc = await payload.findByID({
      collection: 'media',
      id: mediaId as number | string,
      depth: 0,
      overrideAccess: true,
    })
  } catch {
    return Response.json({ ok: false, error: 'Media item not found' }, { status: 404 })
  }

  if (Number(mediaDoc?.tenant) !== Number(tenantId) || body.spaceId != null)
    return Response.json({ error: 'Photo destination mismatch' }, { status: 403 })

  const site = Number(tenantId)
  if (body.cameraSync === true && Number(mediaDoc.createdBy) !== Number(user.id))
    return Response.json({error:'This upload does not belong to your account.'},{status:403})
  const target = body.cameraSync === true
    ? await syncDestination(payload,site,Number(user.id),Number(body.syncSpaceId)).catch(()=>null)
    : null
  if (body.cameraSync === true && !target)
    return Response.json({error:'Review My Nimue before syncing.'},{status:409})

  const mediaChannelSlug = String(body.mediaChannelSlug || 'photos').trim().toLowerCase().replace(/[^a-z0-9-]/g, '') || 'photos'
  const receiptsChannelSlug = String(body.receiptsChannelSlug || 'receipts').trim().toLowerCase().replace(/[^a-z0-9-]/g, '') || 'receipts'
  const screenshotsChannelSlug = String(body.screenshotsChannelSlug || 'screenshots').trim().toLowerCase().replace(/[^a-z0-9-]/g, '') || 'screenshots'
  if (![mediaChannelSlug, receiptsChannelSlug, screenshotsChannelSlug].every(isSyncChannel))
    return Response.json({error:'Choose a media channel in Camera Sync.'},{status:400})
  const isScreenshotInput =
    body.isScreenshot === true ||
    /^screenshot[_-]/i.test(String(mediaDoc?.filename || mediaDoc?.alt || ''))
  const smartRouting = body.smartRouting !== false
  const deviceLabel = typeof body.deviceLabel === 'string' ? body.deviceLabel.slice(0, 60) : undefined

  // Enforce monthly per-plan AI Vision quota + global daily safety circuit-breaker
  let visionQuota: Awaited<ReturnType<typeof consumeAiVisionQuota>> | null = null
  let aiAllowed = false
  if (smartRouting && mediaDoc?.url && mediaDoc?.mimeType) {
    visionQuota = await consumeAiVisionQuota(payload, { tenantId, user })
    aiAllowed = visionQuota.allowed
  }

  const triage: TriageResult =
    (aiAllowed && mediaDoc?.url && mediaDoc?.mimeType
      ? await classifyImageWithGemini(String(mediaDoc.url), String(mediaDoc.mimeType))
      : null) ?? {
      kind: 'photo',
      title: String(mediaDoc?.alt || mediaDoc?.filename || 'Camera Photo'),
      caption: '',
    }

  const isReceiptLike = RECEIPT_KINDS.has(triage.kind)
  const isScreenshot = !isReceiptLike && isScreenshotInput
  if (isScreenshot) {
    triage.kind = 'screenshot'
  }
  const targetSlug = isReceiptLike
    ? receiptsChannelSlug
    : isScreenshot
      ? screenshotsChannelSlug
      : mediaChannelSlug

  // Never resolve a private upload by slug across spaces, even on older clients.
  let preferredFallbackSpaceId = target
  if (!preferredFallbackSpaceId) {
    const buses = await payload.find({ collection:'spaces', depth:0, limit:2, overrideAccess:true,
      where:{and:[{tenant:{equals:site}},{slug:{equals:'ai-bus'}},{visibility:{equals:'private'}}]} })
    if (buses.docs.length !== 1) return Response.json({error:'Missing private destination'},{status:409})
    preferredFallbackSpaceId = buses.docs[0].id
  }
  const resolved = await ensureTargetChannel(payload, {
    tenantId,
    fallbackSpaceId: preferredFallbackSpaceId,
    slug: targetSlug,
    name: isReceiptLike ? 'Receipts & Logs' : isScreenshot ? 'Screenshots' : 'Photos',
    description: isReceiptLike
      ? 'Private vault for auto-routed receipts, fuel pumps, odometer logs, and documents.'
      : isScreenshot
        ? 'Auto-synced device screenshots for quick review and LEO reference.'
        : 'Auto-synced camera photos ready for sharing and photoblog drafts.',
  })
  const targetSpaceId = resolved.spaceId

  // Enrich media.alt with Gemini's human-readable title if alt was just a filename
  if (triage.title && (!mediaDoc.alt || mediaDoc.alt === mediaDoc.filename)) {
    await payload
      .update({
        collection: 'media',
        id: mediaDoc.id,
        data: { alt: triage.title } as never,
        overrideAccess: true,
      })
      .catch(() => {})
  }

  const text = formatMessageMarkdown(triage, deviceLabel)

  const message = await payload.create({
    collection: 'messages' as any,
    data: {
      space: Number(targetSpaceId),
      channel: targetSlug,
      author: user.id,
      tenant: Number(tenantId),
      messageType: 'user',
      content: {
        type: 'text',
        text,
        metadata: {
          autoRouted: true,
          ...(body.cameraSync === true ? { syncOwner: user.id, syncSpace: targetSpaceId } : {}),
          ...sourceEvidence(deviceLabel || ""),
          kind: triage.kind,
          extracted: triage.extracted ?? null,
          fullText: triage.fullText ?? null,
          mediaId: mediaDoc.id,
          mediaUrl: mediaDoc.url,
        },
      },
      attachments: [{ media: mediaDoc.id, caption: triage.title }],
    } as never,
    overrideAccess: true,
  })

  return Response.json({
    ok: true,
    kind: triage.kind,
    channel: targetSlug,
    spaceId: targetSpaceId,
    messageId: (message as { id: number | string }).id,
    title: triage.title,
    fullText: triage.fullText ?? null,
    extracted: triage.extracted ?? null,
    ...(visionQuota
      ? {
          quota: {
            plan: visionQuota.plan,
            used: visionQuota.used,
            limit: visionQuota.limit,
            remaining: visionQuota.remaining,
            aiSkippedForQuota: !visionQuota.allowed,
            quotaNotice: visionQuota.error,
          },
        }
      : {}),
  })
}
