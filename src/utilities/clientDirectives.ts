/**
 * Pattern 1 — Server-to-Client Agentic Directive Protocol (`clientDirectives[]`)
 *
 * Allows server-side LEO tools to emit structured UX & local-state directives
 * (e.g. Nimue SQLite switchboard edits, portal switches, navigation, cache
 * invalidation, camera-sync launch, toasts) over `/api/leo/stream` SSE `done`
 * events without putting LLM keys on client devices.
 */

export type ClientDirective =
  | { type: 'navigate'; route: string; label?: string; auto?: boolean }
  | { type: 'switch_portal'; slug: string }
  | {
      type: 'switchboard_upsert'
      id?: string
      itemText: string
      route: string
      pane?: 'home' | 'settings'
      span?: 'full' | 'half'
    }
  | { type: 'switchboard_remove'; routeOrId: string }
  | { type: 'invalidate_cache'; scopes: Array<'posts' | 'media' | 'switchboard' | 'portals'> }
  | { type: 'open_camera_sync'; autoScan?: boolean }
  | { type: 'refresh_page'; reason?: string }
  | { type: 'toast'; level?: 'ok' | 'info' | 'err'; text: string }

const MARKER_PREFIX = '<!--CLIENT_DIRECTIVE:'
const MARKER_SUFFIX = '-->'
const MARKER_REGEX = /<!--CLIENT_DIRECTIVE:([\s\S]*?)-->/g

export function encodeClientDirectiveMarker(directive: ClientDirective): string {
  return `${MARKER_PREFIX}${JSON.stringify(directive)}${MARKER_SUFFIX}`
}

export function extractClientDirectives(text: string | null | undefined): ClientDirective[] {
  if (!text) return []
  const out: ClientDirective[] = []
  let match: RegExpExecArray | null
  const re = new RegExp(MARKER_REGEX.source, 'g')
  while ((match = re.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(match[1] || '') as Partial<ClientDirective>
      if (parsed && typeof parsed === 'object' && typeof parsed.type === 'string') {
        out.push(parsed as ClientDirective)
      }
    } catch {
      // Ignore malformed marker
    }
  }
  return out
}

export function stripClientDirectives(text: string | null | undefined): string {
  if (!text) return ''
  return text.replace(MARKER_REGEX, '').replace(/\n{3,}/g, '\n\n').trim()
}
