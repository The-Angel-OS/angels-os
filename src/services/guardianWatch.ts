import type { Payload } from 'payload'
import type { Message } from '../payload-types'
import { randomUUID } from 'node:crypto'
import { AIBusRouter } from '../utilities/ai-bus-router'
import { address, command, guide, inspect, review, type Finding, type Watch } from './guardianDesk'

type Job = { ticket: string, operator_id: number, phase: number, generation: number, state: string, event_id: number }
const roles = ['Guardian', 'Researcher', 'Site QA', 'Editor', 'Guardian']
function store(db: Payload) {
  const pool = (db.db as unknown as { pool: { query: (q: string, args: unknown[]) => Promise<{rows: Job[]}> } }).pool
  return async (sql: string, args: unknown[]) => (await pool.query(sql, args)).rows[0]
}
export async function authorized(db: Payload, w: Watch, user: number) {
  const room = await db.findByID({ collection: 'spaces', id: w.space, depth: 0 })
  if (room.visibility !== 'private' || room.tenant !== w.tenant) return false
  const [member, channel, tenant] = await Promise.all([
    db.find({ collection: 'space-memberships', depth: 0, limit: 1, where: { and: [
      { space: { equals: w.space } }, { tenant: { equals: w.tenant } }, { user: { equals: user } },
      { status: { equals: 'active' } }, { role: { equals: 'space_admin' } },
    ] }}),
    db.findByID({ collection: 'channels', id: w.id, depth: 0 }),
    db.findByID({ collection: 'tenants', id: w.tenant, depth: 0 }),
  ])
  return member.docs.length === 1 && channel.space === w.space && channel.tenant === w.tenant &&
    channel.slug === w.channel && tenant.domain === w.slug + '.spacesangels.com'
}

export function publishEvent(db: Payload, w: Watch, text: string, metadata: Record<string, unknown> = {}) {
  return db.create({ collection: 'messages', depth: 0, data: {
    tenant: w.tenant, space: w.space, channel: w.channel, channelRef: w.id,
    messageType: 'ai_agent', content: { text }, metadata: { guardian: metadata as never },
  }})
}

// Each recipient consumes the previous persisted bus event. Only the id committed
// by the dispatcher is eligible, never arbitrary chat messages or @mentions.
export function receive(w: Watch, job: Job, message: Message) {
  const meta = message.metadata as { guardian?: { ticket: string, to: string, phase: number, finding?: Finding } }
  const envelope = meta?.guardian
  const role = roles[job.phase]
  const bus = new AIBusRouter()
  bus.subscribe({ subscriberType: 'angel', subscriberId: role, tenantId: String(w.tenant),
    visibilityLevels: ['tenant'], spaceFilters: [String(w.space)], channelFilters: [w.channel], messageTypes: ['ai_agent'] })
  if (message.id !== job.event_id || message.channelRef !== w.id || message.visibility !== 'tenant' ||
      !bus.route(message).recipients.some(s => s.subscriberId === role) ||
      envelope?.ticket !== job.ticket || envelope.phase !== job.phase - 1 || envelope.to !== role)
    throw Error('Invalid Guardian handoff')
  return envelope.finding
}

async function worker(db: Payload, w: Watch, job: Job) {
  if (job.phase === 0) return { text: 'Researcher, identify the latest published post and count its related stories.' }
  const source = await db.findByID({ collection: 'messages', id: job.event_id, depth: 0 })
  const f = receive(w, job, source)
  if (job.phase === 1) {
    const post = (await db.find({ collection: 'posts', limit: 1, sort: '-publishedOn', depth: 0,
      where: { and: [{ tenant: { equals: w.tenant } }, { _status: { equals: 'published' } }] },
    })).docs[0]
    if (!post || post.tenant !== w.tenant || !post.slug) throw Error('No published article')
    const finding = { slug: post.slug, related: post.relatedPosts?.length || 0 }
    return { finding, text: 'Found ' + finding.related + ' related posts. Site QA, check the public page.\n' + address(w, finding.slug) }
  }
  if (!f) throw Error('Missing evidence')
  const url = address(w, f.slug)
  if (job.phase === 2) {
    const res = await fetch(url, { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(12000) })
    const finding = { ...f, ...inspect(await res.text(), res.status, url, res.headers.get('x-robots-tag') || '') }
    return { finding, text: 'HTTP ' + finding.status + ' · H1 count ' + finding.headings +
      ' · canonical ' + (finding.canonical ? 'matches' : 'missing or different') +
      ' · noindex ' + (finding.excluded ? 'detected' : 'not detected') + '. Editor, review the evidence.' }
  }
  if (job.phase === 3) return { finding: f, text: review(w, f) }
  return { finding: f, text: 'Review complete. Handing back to the publisher. No public changes made.\n' + url + '\n' + guide }
}

async function run(db: Payload, w: Watch, job: Job) {
  const query = store(db)
  const match = " WHERE space_id=$1 AND ticket=$2 AND generation=$3 AND state='running'"
  const key = [w.space, job.ticket, job.generation]
  try {
    while (job.phase < roles.length) {
      if (job.phase) await new Promise(resolve => setTimeout(resolve, 9000))
      if (!await query('SELECT * FROM guardian_watch' + match + ' AND expires_at>now()', key)) return
      if (!await authorized(db, w, job.operator_id)) throw Error('Operator inactive')
      const { text, finding } = await worker(db, w, job)
      // A pause or stop invalidates this generation even during a network request.
      if (!await query('SELECT * FROM guardian_watch' + match + ' AND expires_at>now()', key)) return
      const role = roles[job.phase]
      const event = await publishEvent(db, w, job.ticket + ' · ' + role + '\n' + text, {
        ticket: job.ticket, phase: job.phase, from: role, to: roles[job.phase + 1] || 'Publisher',
        parent: job.event_id, finding,
      })
      const next = await query('UPDATE guardian_watch SET phase=phase+1,event_id=$4,state=$5' + match +
        ' AND phase=$6 RETURNING *', [...key, event.id, job.phase === roles.length - 1 ? 'complete' : 'running', job.phase])
      if (!next) return
      job = next
    }
  } catch (error) {
    db.logger.warn({ msg: 'Guardian check stopped', ticket: job.ticket, err: error })
    const failed = await query("UPDATE guardian_watch SET state='blocked'" + match + ' RETURNING *', key)
    if (failed && await authorized(db, w, job.operator_id))
      await publishEvent(db, w, job.ticket + ' · Guardian\nBlocked during ' + roles[job.phase] + '. Check the source and run again. No public changes made.')
  }
}

export async function operate(db: Payload, w: Watch, user: number, text: string) {
  const action = command(text)
  if (!action || !await authorized(db, w, user)) throw Error('Guardian operator required')
  const query = store(db)
  await query("UPDATE guardian_watch SET state='expired' WHERE space_id=$1 AND state IN ('running','paused') AND expires_at<=now()", [w.space])
  let job: Job | undefined
  if (action === 'run') {
    job = await query(`INSERT INTO guardian_watch (space_id,ticket,operator_id,state,expires_at)
      VALUES ($1,$2,$3,'running',now()+interval '15 minutes')
      ON CONFLICT (space_id) DO UPDATE SET ticket=$2,operator_id=$3,state='running',phase=0,event_id=NULL,
      generation=guardian_watch.generation+1,expires_at=excluded.expires_at
      WHERE guardian_watch.state NOT IN ('running','paused') RETURNING *`,
      [w.space, w.prefix + '-' + randomUUID().slice(0,8), user])
  } else if (['pause','resume','stop'].includes(action)) {
    const state = action === 'pause' ? 'paused' : action === 'resume' ? 'running' : 'stopped'
    job = await query(`UPDATE guardian_watch SET state=$2,generation=generation+1,operator_id=$3
      WHERE space_id=$1 AND state IN ('running','paused') AND state<>$2 RETURNING *`, [w.space, state, user])
  }
  if (job?.state === 'running') {
    const finished = run(db, w, job)
    finished.catch(() => db.logger.error('Guardian run interrupted'))
    return { finished, ticket: job.ticket }
  }
  const current = job || await query('SELECT * FROM guardian_watch WHERE space_id=$1', [w.space])
  await publishEvent(db, w, (current ? current.ticket + ' · ' + current.state + ' · ' + current.phase + '/5' : 'Guardian · Ready') +
    '\n' + guide)
  return {}
}
