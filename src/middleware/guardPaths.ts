// The locale router must never turn unrecognized root filenames into the homepage.
// Keep in sync with public/ and the explicit file routes in src/app.
const publicFiles = new Set([
  'angel-mark-small.svg', 'angel-mark.svg', 'apple-touch-icon.png', 'embed.js',
  'favicon-32x32.png', 'favicon.png', 'icon-512.png', 'og-fallback.jpg',
  'favicon.ico', 'robots.txt', 'llms.txt', 'sitemap.xml', 'manifest.webmanifest',
  'manifest.json', 'site.webmanifest', 'ads.txt', 'app-ads.txt', 'rss.xml', 'feed.xml',
])
const sensitive = /^\/(?:_darcs\/prefs\/binaries|cvs\/root|parseable-env-secret|aws[-_]credentials|configprops|_profiler|server-status|error_log)$/i
// These are plausible editorial slugs on other portals. Reserve only on the
// two platform hosts involved in the incident, never under posts or dashboard.
const platformOnly = /^\/(?:core|backup|backups|credentials|config|configs|secrets)$/i

export function normalizedPath(path: string) {
  try {
    return decodeURIComponent(path).replace(/\\/g, '/').replace(/\/{2,}/g, '/')
  } catch { return path }
}

export function reservedPath(path: string, hostname: string) {
  const key = path.replace(/\/$/, '').toLowerCase()
  if (sensitive.test(key)) return true
  if (/^(?:www\.)?spacesangels\.com\.?$/i.test(hostname) && platformOnly.test(key)) return true
  const name = key.slice(1)
  if (name.includes('/') || !name.includes('.')) return false
  return !publicFiles.has(name) && !/^sitemap-\d+\.xml$/.test(name) && !/^google[a-f0-9]+\.html$/.test(name)
}

// One aggregate per site per worker. No raw URLs, addresses, cookies or queries.
// Emit the first event and geometric milestones, even under sustained traffic.
export function makeProbeCounter() {
  const counters = new Map<string, { start: number, count: number }>()
  return (host: string, now = Date.now()) => {
    const key = /^(?:[a-z0-9-]{1,63}\.)?spacesangels\.com$/i.test(host) ? host.toLowerCase() : 'other'
    const bucket = counters.size >= 256 && !counters.has(key) ? 'other' : key
    let row = counters.get(bucket)
    if (!row || now - row.start >= 60_000) {
      row = { start: now, count: 0 }
      counters.set(bucket, row)
    }
    const count = ++row.count
    if (count !== 1 && (count < 8 || (count & (count - 1)) !== 0)) return
    return { event: count === 1 ? 'guardian.path_denied' : 'guardian.probe_burst', site: bucket, count, windowSeconds: 60 }
  }
}
export const recordProbe = makeProbeCounter()
