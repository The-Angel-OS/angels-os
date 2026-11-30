/**
 * Oqtane Management Suite #21.2 — In-Context "Edit Mode" Bar utilities.
 *
 * Lightweight client-side Edit Mode state (synchronized across AdminBar,
 * PortalSwitcher, and per-block EditableBlockChrome via localStorage +
 * CustomEvent) plus pure URL & LEO prompt builders for unit testing.
 */

export const EDIT_MODE_STORAGE_KEY = 'angelos.editMode'
export const EDIT_MODE_EVENT = 'angelos:edit-mode'

const BLOCK_LABELS: Record<string, string> = {
  archive: 'Archive Grid',
  banner: 'Banner',
  calendar: 'Calendar',
  carousel: 'Carousel',
  comments: 'Comments',
  content: 'Content',
  coursePlayer: 'Course Player',
  courseStudio: 'Course Studio',
  cta: 'Call to Action',
  donation: 'Donation',
  faq: 'FAQ',
  featuredEndeavors: 'Featured Portals',
  formBlock: 'Form',
  gallery: 'Gallery',
  globeAtlas: '3D Globe Atlas',
  googleReviews: 'Reviews',
  mediaBlock: 'Media',
  mediaText: 'Media + Text',
  membership: 'Memberships',
  merlinControl: 'Control Panel',
  productPanel: 'Product Panel',
  showcase: 'Showcase',
  threeItemGrid: '3-Item Grid',
  ticketForm: 'Support Ticket Form',
  transcript: 'Transcript',
  trustRow: 'Trust Row',
  userPortals: 'User Portals',
  video: 'Video',
  workQuiz: 'Work Quiz',
}

export function formatBlockLabel(blockType?: string | null, blockName?: string | null): string {
  const cleanName = typeof blockName === 'string' ? blockName.trim() : ''
  const typeLabel = (blockType && BLOCK_LABELS[blockType]) || blockType || 'Block'
  return cleanName ? `${typeLabel} (${cleanName})` : typeLabel
}

export interface EditModeLinkInput {
  pathname?: string
  collection?: string | null
  docId?: string | number | null
  adminUrl?: string | null
  blockIndex?: number
  blockType?: string | null
  blockName?: string | null
}

export interface EditModeLinks {
  openInAdminHref: string | null
  addBlockHref: string | null
  newChildPageHref: string | null
  askLeoHref: string
  blockLabel: string
}

export function buildEditModeLinks(input: EditModeLinkInput): EditModeLinks {
  const safePath = input.pathname && input.pathname.startsWith('/') ? input.pathname : '/'
  const returnQuery = `returnTo=${encodeURIComponent(safePath)}&returnLabel=${encodeURIComponent('Site')}`

  const baseAdmin =
    input.adminUrl ||
    (input.collection && input.docId != null
      ? `/admin/collections/${input.collection}/${input.docId}`
      : null)

  const openInAdminHref = baseAdmin
    ? `${baseAdmin}${baseAdmin.includes('?') ? '&' : '?'}${returnQuery}`
    : null

  const addBlockHref = openInAdminHref ? `${openInAdminHref}#field-layout` : null

  const newChildPageHref =
    input.collection === 'pages' && input.docId != null
      ? `/admin/collections/pages/create?parent=${encodeURIComponent(String(input.docId))}&${returnQuery}`
      : `/admin/collections/pages/create?${returnQuery}`

  const blockLabel = formatBlockLabel(input.blockType, input.blockName)

  const promptText =
    typeof input.blockIndex === 'number'
      ? `Help me edit block #${input.blockIndex + 1} (${blockLabel}) on ${safePath}${input.docId != null ? ` (page ID ${input.docId})` : ''}.`
      : `Help me edit the page at ${safePath}${input.docId != null ? ` (${input.collection || 'pages'} #${input.docId})` : ''}.`

  const askLeoHref = `/dashboard/spaces?prompt=${encodeURIComponent(promptText)}`

  return {
    openInAdminHref,
    addBlockHref,
    newChildPageHref,
    askLeoHref,
    blockLabel,
  }
}

export function readEditMode(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.localStorage.getItem(EDIT_MODE_STORAGE_KEY) === 'on'
  } catch {
    return false
  }
}

export function writeEditMode(enabled: boolean): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(EDIT_MODE_STORAGE_KEY, enabled ? 'on' : 'off')
  } catch {
    /* ignore storage errors */
  }
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.aosEditMode = enabled ? 'on' : 'off'
  }
  window.dispatchEvent(new CustomEvent(EDIT_MODE_EVENT, { detail: { enabled } }))
}
