import { mission, moments, videoMatches } from '../utilities/videoMoments'
import type { Payload, Where } from 'payload'
import { pool } from './guardianTurn'
import { drivePlace } from '../utilities/discovery'
const topics = [
  'Reddick',
  'Ocala',
  'Clearwater',
  'Safety Harbor',
  'Flemington',
  'I-75',
  'Dogs',
  'Nature',
  'Music',
  'History',
  'Technology',
]
function command(text: string) {
  const raw = text
    .trim()
    .replace(/^(?:leo[ ,]+)?(?:please )?/i, '')
    .replace(/[?!.]+$/, '')
  const interest = /^(?:set|change) my interest to (.+)$/i.exec(raw)
  if (interest)
    return {
      kind: 'interest',
      topic: topics.find((t) => t.toLowerCase() === interest[1].toLowerCase()),
    }
  if (/^clear my interest$/i.test(raw)) return { kind: 'interest', topic: '' }
  if (/^show my video bookmark$/i.test(raw)) return { kind: 'show' }
  if (/^clear my video bookmark$/i.test(raw)) return { kind: 'clear' }
  const confirmation = /^confirm clear bookmark ([1-9]\d{0,9}) at (\d{1,5}):([0-5]\d)$/i.exec(raw)
  if (confirmation)
    return {
      kind: 'confirm',
      post: Number(confirmation[1]),
      seconds: Number(confirmation[2]) * 60 + Number(confirmation[3]),
    }
}
async function control(
  payload: Payload,
  user: number,
  tenant: number,
  cmd: NonNullable<ReturnType<typeof command>>,
) {
  if (!Number.isSafeInteger(tenant) || tenant < 1) throw Error()
  if (cmd.kind === 'interest') {
    if (cmd.topic === undefined) return 'Choose one interest from ' + topics.join(', ') + '.'
    const key = 'portal-interest-v1-' + tenant
    const doc = await payload.db.upsert({
      collection: 'payload-preferences',
      where: {
        and: [
          { key: { equals: key } },
          { 'user.value': { equals: user } },
          { 'user.relationTo': { equals: 'users' } },
        ],
      },
      data: { user: { relationTo: 'users', value: user }, key, value: { topic: cmd.topic } },
    })
    if (doc?.value?.topic !== cmd.topic) throw Error()
    return cmd.topic
      ? 'Interest saved for this portal · ' + cmd.topic + '. Refresh your briefing for suggestions.'
      : 'Interest cleared in this portal. Suggestions use your saved stories.'
  }
  const key = 'portal-watch-v1-' + tenant
  const db = pool(payload)
  const { rows } = await db.query(
    "SELECT p.id,p.value FROM payload_preferences p JOIN payload_preferences_rels r ON r.parent_id=p.id AND r.path='user' WHERE r.users_id=$1 AND p.key=$2 LIMIT 2",
    [user, key],
  )
  if (rows.length > 1) throw Error()
  const v = rows[0]?.value
  if (!v?.post) return 'No video bookmark in this portal yet.'
  if (
    !Number.isSafeInteger(v.post) ||
    v.post <= 0 ||
    !Number.isInteger(v.seconds) ||
    v.seconds < 1 ||
    v.seconds > 604800 ||
    typeof v.video !== 'string' ||
    !/^[a-zA-Z0-9_-]{11}$/.test(v.video)
  )
    throw Error()
  const stamp = Math.floor(v.seconds / 60) + ':' + String(v.seconds % 60).padStart(2, '0')
  if (cmd.kind === 'clear')
    return (
      'To remove this portal’s bookmark, reply “Confirm clear bookmark ' +
      v.post +
      ' at ' +
      stamp +
      '”.'
    )
  if (cmd.kind === 'confirm') {
    const changed = 'Bookmark changed. Ask again before clearing it.'
    if (cmd.post !== v.post || cmd.seconds !== v.seconds) return changed
    const result = await db.query(
      "UPDATE payload_preferences p SET value='{}',updated_at=NOW() WHERE p.id=$1 AND p.key=$2 AND p.value::jsonb=$3::jsonb AND EXISTS (SELECT 1 FROM payload_preferences_rels r WHERE r.parent_id=p.id AND r.path='user' AND r.users_id=$4) RETURNING p.id",
      [rows[0].id, key, JSON.stringify(v), user],
    )
    return result.rows.length === 1 ? 'Video bookmark cleared in this portal.' : changed
  }
  throw Error()
}

type Actor = { tenantId: number; slug: string }
export function exploreIntent(input: string) {
  if (command(input)) return 'control'
  const s = input
    .trim()
    .toLowerCase()
    .replace(/[?!.]+$/, '')
    .replace(/^(?:leo[ ,]+)?(?:please )?/, '')
  if (/^(?:(?:show|give|read)(?: me)? )?(?:my )?(?:guardian |daily )?briefing$/.test(s))
    return 'brief'
  if (/^(?:(?:show|list|open)(?: me)? )?(?:my )?(?:saved stories|favorites|favourites)$/.test(s))
    return 'saved'
  if (
    /^(?:continue exploring|(?:show |find |suggest |show me )?(?:related|similar|more) drives(?: (?:in|around|near) (?:reddick|ocala|clearwater|safety harbor|flemington|i-75))?)$/.test(
      s,
    )
  )
    return 'more'
  if (/^(?:show |check |what is |what's )?(?:my )?(?:quest|field walk) progress$/.test(s))
    return 'walk'
}
export async function exploreReply(
  payload: Payload,
  actor: Actor | null,
  user: number,
  text: string,
) {
  const mode = exploreIntent(text)
  if (!mode) return null
  if (!actor || !Number.isSafeInteger(user) || user < 1)
    return 'Open your private Leo chat in this portal to check saved stories or progress.'
  const { tenantId, slug } = actor
  const crew = tenantId === 5 && slug === 'clearwater-cruisin'
  if (mode === 'walk' && !crew) return 'The field walk is available in Clearwater Cruisin.'
  const query = async (extra: Where[], limit: number) =>
    (
      await payload.find({
        collection: 'posts',
        overrideAccess: false,
        depth: 0,
        limit,
        sort: '-publishedOn',
        req: { headers: new Headers({ 'x-tenant-id': slug }) },
        select: { title: true, slug: true, sourceUrl: true },
        where: {
          and: [
            { tenant: { equals: tenantId } },
            { _status: { equals: 'published' } },
            { access: { equals: 'public' } },
            { publishedOn: { less_than_equal: new Date().toISOString() } },
            ...extra,
          ],
        },
      })
    ).docs.filter((p) => p.slug && /^[a-z0-9-]+$/i.test(p.slug))
  const cmd = command(text)
  if (cmd && cmd.kind !== 'show') return control(payload, user, tenantId, cmd)
  if (mode === 'brief' || cmd?.kind === 'show') {
    const names = [
      'portal-stories-v1-' + tenantId,
      'portal-interest-v1-' + tenantId,
      'portal-watch-v1-' + tenantId,
      'portal-moments-v1-' + tenantId,
      ...['Highlights', ...topics].map(
        (t) => 'portal-cut-v1-' + tenantId + '-' + Buffer.from(t.toLowerCase()).toString('hex'),
      ),
      ...(crew ? ['clearwater-walk-v1'] : []),
    ]
    const result = await pool(payload).query(
      "SELECT p.key,p.value FROM payload_preferences p JOIN payload_preferences_rels r ON r.parent_id=p.id AND r.path='user' WHERE r.users_id=$1 AND p.key=ANY($2::text[])",
      [user, names],
    )
    const prefs = new Map<string, any>()
    for (const r of result.rows) {
      if (!names.includes(r.key) || prefs.has(r.key)) throw Error()
      prefs.set(r.key, r.value)
    }
    const list = prefs.get(names[0]) ?? []
    if (
      !Array.isArray(list) ||
      list.length > 30 ||
      !list.every((id) => Number.isSafeInteger(id) && id > 0)
    )
      throw Error()
    const interest = prefs.get(names[1])?.topic
    const topic = typeof interest === 'string' && topics.includes(interest) ? interest : ''
    const v = prefs.get(names[2])
    const watch =
      v &&
      Number.isSafeInteger(v.post) &&
      v.post > 0 &&
      Number.isSafeInteger(v.seconds) &&
      v.seconds > 0 &&
      v.seconds <= 604800 &&
      typeof v.video === 'string' &&
      /^[a-zA-Z0-9_-]{11}$/.test(v.video)
        ? v
        : null
    const shelf = mode === 'brief' ? moments(prefs.get(names[3])) : []
    const ids = [
      ...new Set<number>([...list, ...(watch ? [watch.post] : []), ...shelf.map((m) => m.post)]),
    ]
    const posts = ids.length ? await query([{ id: { in: ids } }], 71) : []
    const latest = list.map((id) => posts.find((p) => p.id === id)).find(Boolean)
    const lines = ['Your Guardian briefing']
    const link = (p: { title: string; slug?: string | null }, time = 0) =>
      '[' +
      p.title.replace(/[\[\]\\<>*_~\x00-\x1F]/g, ' ').slice(0, 120) +
      '](/posts/' +
      p.slug +
      (time ? '?t=' + time : '') +
      ')'
    if (watch) {
      const post = posts.find((p) => p.id === watch.post)
      if (post)
        lines.push(
          'Resume at ' +
            Math.floor(watch.seconds / 60) +
            ':' +
            String(watch.seconds % 60).padStart(2, '0') +
            ' · ' +
            link(post, watch.seconds),
        )
    }
    if (cmd?.kind === 'show') return lines[1] || 'No available video bookmark in this portal.'
    lines.push(
      latest
        ? 'Latest favorite · ' + link(latest)
        : 'Save a public story to personalize this list.',
    )
    if (crew) {
      const n = prefs.get('clearwater-walk-v1')?.completed ?? 0
      if (Number.isInteger(n) && n >= 0 && n <= 3)
        lines.push(
          'Field walk · ' +
            n +
            ' / 3 · ' +
            ['Street storyteller', 'Ten quiet seconds', 'Director’s cut', 'Complete'][n],
        )
    }
    const target = topic || 'Highlights'
    const visible = shelf.flatMap((m) => {
      const item = posts.find((p) => videoMatches(p, m))
      return item ? [{ m, item }] : []
    })
    const progress = new Set(
      visible
        .filter(({ m }) => m.collection.toLowerCase() === target.toLowerCase())
        .map(({ m }) => m.post),
    ).size
    lines.push(
      'Personal quest · ' +
        target +
        ' · ' +
        (progress >= 2
          ? 'Complete'
          : progress +
            ' / 2 videos. ' +
            mission(topic) +
            ' Save named moments in “' +
            target +
            '”.'),
    )
    const project = prefs.get(
      'portal-cut-v1-' + tenantId + '-' + Buffer.from(target.toLowerCase()).toString('hex'),
    )
    const shots: unknown[] = Array.isArray(project?.shots) ? project.shots : []
    const projectPosts = new Set<number>()
    const usable =
      shots.length > 0 &&
      shots.length <= 40 &&
      shots.every((s: any) => {
        if (
          !s ||
          !visible.some(
            ({ m }) =>
              m.collection.toLowerCase() === target.toLowerCase() &&
              m.post === s.post &&
              m.video === s.video &&
              m.seconds === s.seconds,
          )
        )
          return false
        projectPosts.add(s.post)
        return true
      })
    const finished = project?.finished
    lines.push(
      'Video project · ' +
        target +
        ' · ' +
        (progress < 2
          ? 'Step 1 of 3. Save moments in two videos.'
          : !usable || projectPosts.size < 2
            ? 'Step 2 of 3. Open collections, arrange two videos and save your draft.'
            : typeof finished === 'string' &&
                Number.isFinite(Date.parse(finished)) &&
                new Date(finished).toISOString() === finished
              ? 'Finished ' + finished.slice(0, 10) + ' · ' + shots.length + ' moments.'
              : 'Step 3 of 3. Review the post text and choose Finish quest.'),
    )
    for (const { m, item } of visible.slice(0, 3)) {
      const label = m.name.replace(/[\[\]\\<>*_~\x00-\x1F]/g, ' ')
      lines.push('Moment · ' + label + ' · ' + link(item, m.seconds))
    }
    const term = topic || (crew ? drivePlace(null, latest?.title || '') : '')
    const extra: Where[] = []
    if (term) extra.push({ title: { like: term } })
    if (ids.length) extra.push({ id: { not_in: ids } })
    const next = (await query(extra, 1))[0]
    if (next) lines.push((term ? 'More about ' + term : 'Recent story') + ' · ' + link(next))
    else if (term) lines.push('No new matches for ' + term + ' yet.')
    return lines.join('\n\n')
  }

  const key = mode === 'walk' ? 'clearwater-walk-v1' : 'portal-stories-v1-' + tenantId
  const prefs = await pool(payload).query(
    "SELECT p.value FROM payload_preferences p JOIN payload_preferences_rels r ON r.parent_id=p.id AND r.path='user' WHERE r.users_id=$1 AND p.key=$2 LIMIT 2",
    [user, key],
  )
  if (prefs.rows.length > 1) throw Error()
  const value = prefs.rows[0]?.value
  if (mode === 'walk') {
    const count = value?.completed ?? 0
    if (!Number.isInteger(count) || count < 0 || count > 3) throw Error()
    return (
      'Clearwater field walk · ' +
      count +
      ' / 3. ' +
      [
        'Next up is Street storyteller.',
        'Next up is Ten quiet seconds.',
        'Next up is Director’s cut.',
        'You finished the field walk.',
      ][count] +
      ' Your notes stay on the device where you wrote them.'
    )
  }
  const ids: number[] = value ?? []
  if (
    !Array.isArray(ids) ||
    ids.length > 30 ||
    !ids.every((id) => Number.isSafeInteger(id) && id > 0)
  )
    throw Error()
  const saved = ids.length
    ? (await query([{ id: { in: ids } }], 30)).sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
    : []
  const place =
    crew && mode === 'more'
      ? drivePlace(null, text) || drivePlace(null, saved[0]?.title || '')
      : undefined
  const found =
    mode === 'saved'
      ? saved
      : await query(
          [
            ...(place ? [{ title: { like: place } }] : []),
            ...(ids.length ? [{ id: { not_in: ids } }] : []),
          ],
          3,
        )
  if (!found.length)
    return mode === 'saved'
      ? 'No public account favorites here yet. Use Save to account on a story.'
      : 'No more matching public stories here yet.'
  const header =
    mode === 'saved'
      ? 'Your saved stories'
      : place
        ? 'More drives around ' + place
        : 'More from this portal'
  return [
    header,
    ...found
      .slice(0, 6)
      .map(
        (p) =>
          '• [' +
          p.title.replace(/[\[\]\\<>*_~\x00-\x1F]/g, ' ').slice(0, 120) +
          '](/posts/' +
          p.slug +
          ')',
      ),
  ].join('\n\n')
}
