import type { Payload } from 'payload'

// Existing conversations cannot opt in retroactively.
const opening = '2026-12-21T02:30:00.000Z'
type Channel = { tenant: number; space: number; channel: number }
type Row = Record<string, unknown>

export function publicNote(row: Row, scope: Channel) {
  if (row.tenant !== scope.tenant || row.space !== scope.space ||
      row.channelRef !== scope.channel || row.channel !== 'main' ||
      row.visibility !== 'tenant' || row.status !== 'active' || row.messageType !== 'user' ||
      typeof row.createdAt !== 'string' || !(Date.parse(row.createdAt) >= Date.parse(opening))) return []
  const content = row.content as { text?: unknown } | null
  if (typeof content?.text !== 'string' || !content.text.startsWith('[public] ')) return []
  const text = content.text.slice(9).trim()
  if (!text || text.length > 1200) return []
  return [{ text, date: new Date(row.createdAt).toISOString() }]
}

export async function publicCommunity(payload: Payload, host: string) {
  const domain = host.toLowerCase().split(':')[0]
  if (!/^[a-z0-9.-]+$/.test(domain)) return null
  const opts = { depth: 0, limit: 2, overrideAccess: true } as const
  const tenants = await payload.find({ ...opts, collection: 'tenants',
    where: { domain: { equals: domain === 'spacesangels.com' ? 'www.spacesangels.com' : domain } },
    select: { name: true } })
  if (tenants.docs.length !== 1) return null
  const tenant = tenants.docs[0]
  const spaces = await payload.find({ ...opts, collection: 'spaces', select: { name: true },
    where: { tenant: { equals: tenant.id }, slug: { equals: 'community' },
      visibility: { equals: 'community' }, isSystem: { equals: false } } })
  if (spaces.docs.length !== 1) return null
  const space = spaces.docs[0].id
  const channels = await payload.find({ ...opts, collection: 'channels', select: { name: true },
    where: { tenant: { equals: tenant.id }, space: { equals: space }, slug: { equals: 'main' }, source: { equals: 'native' },
      type: { equals: 'general' } } })
  if (channels.docs.length !== 1) return null
  const channel = channels.docs[0].id
  const messages = await payload.find({ ...opts, collection: 'messages', limit: 100, sort: '-createdAt',
    where: { tenant: { equals: tenant.id }, space: { equals: space }, channelRef: { equals: channel },
      channel: { equals: 'main' }, visibility: { equals: 'tenant' }, status: { equals: 'active' },
      messageType: { equals: 'user' }, createdAt: { greater_than_equal: opening } },
    select: { tenant:true, space:true, channelRef:true, channel:true, visibility:true, status:true,
      messageType:true, createdAt:true, content:true } })
  return { name: tenant.name, space, notes: messages.docs.flatMap(row =>
    publicNote({ ...row }, { tenant: tenant.id, space, channel })).slice(0,20) }
}
