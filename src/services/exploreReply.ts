import type { Payload, Where } from 'payload'
import { pool } from './guardianTurn'
import { drivePlace } from '../utilities/discovery'
type Actor = { tenantId: number; slug: string }
export function exploreIntent(input: string) {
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
        select: { title: true, slug: true },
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
  if (mode === 'brief') {
    const names = [
      'portal-stories-v1-' + tenantId,
      'portal-interest-v1-' + tenantId,
      'portal-watch-v1-' + tenantId,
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
    const topic =
      typeof interest === 'string' &&
      [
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
      ].includes(interest)
        ? interest
        : ''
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
    const ids = [...new Set<number>(watch ? [...list, watch.post] : list)]
    const posts = ids.length ? await query([{ id: { in: ids } }], 31) : []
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
