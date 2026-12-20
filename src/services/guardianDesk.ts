export const watches = [
  { tenant: 50, space: 129, id: 970, slug: 'hauntedmoon', channel: 'hm-guardian', prefix: 'HM' },
  { tenant: 5, space: 131, id: 969, slug: 'clearwater-cruisin', channel: 'cc-guardian', prefix: 'CC' },
] as const
export type Watch = typeof watches[number]
export function watchFor(space: unknown, channel: string) {
  return watches.find(w => String(w.space) === String(space) && w.channel === channel)
}
export function command(text: string) {
  return text.trim().toLowerCase().match(/^\/?guardian\s+(run|pause|resume|stop|status|help)$/)?.[1]
}
export const guide = 'Type guardian run to check the latest published post. Use guardian pause, guardian resume, guardian stop or guardian status. Only a space administrator can operate this desk. No publishing or paid calls.'
export type Finding = { slug: string, related: number, status?: number, headings?: number, canonical?: boolean, excluded?: boolean }
export function address(w: Watch, slug: string) {
  if (!/^[a-z0-9][a-z0-9_-]*$/i.test(slug)) throw Error('Invalid article path')
  return 'https://' + w.slug + '.spacesangels.com/posts/' + slug
}
export function inspect(html: string, status: number, url: string, robots: string) {
  const tags = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '').match(/<(?:meta|link|h1)\b[^>]*>/gi) || []
  const attr = (tag: string, key: string) => tag.match(new RegExp('\\s' + key + '=["\']([^"\']*)', 'i'))?.[1] || ''
  return {
    status,
    headings: tags.filter(t => /^<h1\b/i.test(t)).length,
    canonical: tags.some(t => attr(t, 'rel') === 'canonical' && attr(t, 'href').replace(/\/$/, '') === url),
    excluded: /\b(noindex|none)\b/i.test([robots, ...tags.filter(t => /^(robots|googlebot)$/i.test(attr(t, 'name'))).map(t => attr(t, 'content'))].join(' ')),
  }
}
export function review(w: Watch, f: Finding) {
  const items = [
    f.status !== 200 && 'Check public availability',
    f.headings !== 1 && 'Check the article heading',
    !f.canonical && 'Verify the canonical URL',
    f.excluded && 'Check the search exclusion before changing it',
    !f.related && 'Choose a related post in Payload',
  ].filter(Boolean)
  return items.length ? 'Needs review · ' + items.join(' · ') :
    'Checked items passed. Next human check · ' + (w.prefix === 'HM'
      ? 'Try the playable scene on a phone and check the route back to the story.'
      : 'Check the lead media on a phone and follow a related story.')
}
