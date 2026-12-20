/**
 * LEO Oqtane Management & Site Maintenance Tools
 *
 * Gives LEO first-class internal control over the Oqtane Management Suite
 * (#21.1–#21.7) and recurring site maintenance without bloating leo-data-tools.ts:
 *
 *   1. `manage_scheduled_jobs` (platform standing) — list all 11 recurring cron jobs,
 *      toggle enable/pause, trigger Run Now (youtube-poll, sequence-tick, etc.),
 *      or run `prune_logs` (prune bots, aged site_visits, and aged payload_jobs).
 *   2. `manage_recycle_bin` (manager standing) — Dr. Crusher's Healing Wand:
 *      list deleted Pages/Posts/Products/Spaces, 1-click restore, or purge.
 *   3. `manage_portal_ops` (manager standing) — list/create/delete 301 Redirects,
 *      set Role x Permission Matrix rules, or summarize the portal Site Blueprint.
 */
import type Anthropic from '@anthropic-ai/sdk'
import type { Payload } from 'payload'

import { encodeClientDirectiveMarker, type ClientDirective } from '@/utilities/clientDirectives'
import { getSetting, getSettings, setSetting } from '@/services/SettingService'
import { getNavOverrides, setNavOverrides } from '@/utilities/navOverrides'
import { normalizeParentId, wouldCreateCycle } from '@/utilities/pageTree'
import { resolveEmailSender } from '@/utilities/resolveEmailSender'
import {
  buildJobView,
  formatDurationMs,
  formatIntervalLabel,
  getScheduledJobDef,
  mergeJobStates,
  parseJobState,
  resolveIntervalMinutes,
  summarizeJobResponse,
} from '@/utilities/scheduledJobs'
import {
  deleteRecycleBinEntry,
  getRecycleBinEntry,
  listRecycleBinEntries,
  sanitizeDocForRestore,
  VALID_RECYCLE_COLLECTIONS,
  type RecycleCollection,
} from '@/utilities/recycleBin'
const VALID_ENTITY_NAMES = new Set(['page', 'space', 'applet'])
const VALID_PERMISSIONS = new Set(['View', 'Edit', 'Manage'])
const VALID_ROLES = new Set([
  'All Users',
  'Registered Users',
  'tenant_member',
  'tenant_manager',
  'tenant_admin',
])

function normalizeRedirectFrom(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  if (withSlash.includes('..') || /\s/.test(withSlash)) return null
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '').toLowerCase() : '/'
}

function isValidRedirectTarget(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) return false
  if (trimmed.startsWith('/')) return !/\s/.test(trimmed)
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}
const JOBS_SCOPE = { entityName: 'ScheduledJobs', entityId: 'global' }

type CronHandler = (req: never) => Promise<Response>

async function loadJobHandler(jobId: string): Promise<CronHandler | null> {
  switch (jobId) {
    case 'sequence-tick':
      return (await import('@/endpoints/sequence-tick')).sequenceTickHandler as CronHandler
    case 'youtube-poll':
      return (await import('@/endpoints/youtube-poll')).youtubePollHandler as CronHandler
    case 'video-harvester':
      return (await import('@/endpoints/video-harvester-ops')).harvesterCronHandler as CronHandler
    case 'spaces-digest':
      return (await import('@/endpoints/spaces-notifications')).spacesDigestCronHandler as CronHandler
    case 'email-poll':
      return (await import('@/endpoints/email-poll')).emailPollHandler as CronHandler
    case 'connector-health-cron':
      return (await import('@/endpoints/connector-health-cron')).connectorHealthCronHandler as CronHandler
    case 'events-complete-cron':
      return (await import('@/endpoints/events-complete-cron')).eventsCompleteCronHandler as CronHandler
    case 'heal-stalled-messages':
      return (await import('@/endpoints/heal-stalled-messages')).healStalledMessagesHandler as CronHandler
    case 'federation-heartbeat':
      return (await import('@/endpoints/federation-heartbeat-cron')).federationHeartbeatCronHandler as CronHandler
    case 'notifications-poll':
      return (await import('@/endpoints/notifications-poll')).notificationsPollHandler as CronHandler
    case 'verify-onboarding':
      return (await import('@/endpoints/verify-onboarding')).verifyOnboardingHandler as CronHandler
    case 'solvency-briefing':
      return (await import('@/endpoints/solvency-briefing')).solvencyBriefingHandler as CronHandler
    case 'log-consolidate':
      return (await import('@/endpoints/log-consolidate')).logConsolidateHandler as CronHandler
    default:
      return null
  }
}

export const OQTANE_TOOLS: Anthropic.Tool[] = [
  {
    name: 'manage_scheduled_jobs',
    description:
      'Inspect, add/remove custom automations (Processor Pattern: daily-digest, liked-videos-harvest, youtube-channel-sync), enable/pause, change cadence/schedule (5m..weekly or custom intervalMinutes), or run Angel OS scheduled jobs (youtube-poll, video-harvester, spaces-digest, sequence-tick, log-consolidate, etc.) and run site maintenance.',
    input_schema: {
      type: 'object' as const,
      properties: {
        action: {
          type: 'string',
          enum: [
            'list',
            'list_processors',
            'create_automation',
            'delete_automation',
            'toggle',
            'set_schedule',
            'run',
            'prune_logs',
          ],
          description: 'Action to perform.',
        },
        jobId: {
          type: 'string',
          description:
            'Job slug or dynamic instance ID (required for toggle/set_schedule/run/delete_automation), e.g. "youtube-poll" or "inst:daily-digest:paranormal".',
        },
        processorType: {
          type: 'string',
          enum: ['daily-digest', 'liked-videos-harvest', 'youtube-channel-sync'],
          description: 'Processor type for action="create_automation".',
        },
        name: {
          type: 'string',
          description:
            'Human name for action="create_automation" (e.g. "Paranormal Digest", "Liked Videos Digest").',
        },
        enabled: {
          type: 'boolean',
          description: 'Desired enabled state (for action="toggle").',
        },
        preset: {
          type: 'string',
          enum: ['5m', '10m', '15m', '30m', 'hourly', '6h', '12h', 'daily', 'weekly', 'default'],
          description: 'Schedule cadence preset (for action="set_schedule" or "create_automation").',
        },
        intervalMinutes: {
          type: 'number',
          description: 'Optional custom cadence in minutes (5 to 43200).',
        },
        pruneBotsNow: {
          type: 'boolean',
          description: 'When action="prune_logs", wipe all bot site_visits immediately.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_revisions',
    description:
      'List revision history or revert/undo a bad take on any Page or Blog Post using Payload CMS built-in version history (_pages_v / _posts_v). Use when the user says "revert this page", "undo that change", "bad take — roll back", or "show revision history". Automatically refreshes the user\'s live browser on restore.',
    input_schema: {
      type: 'object' as const,
      properties: {
        action: {
          type: 'string',
          enum: ['list_versions', 'restore_version'],
          description: 'list_versions = inspect recent saved revisions; restore_version = roll back to a specific versionId (or the immediately previous revision if versionId is omitted).',
        },
        collection: {
          type: 'string',
          enum: ['pages', 'posts'],
          description: 'Target collection ("pages" or "posts").',
        },
        docId: {
          type: 'number',
          description: 'ID of the Page or Post (from Current Screen Context or query).',
        },
        versionId: {
          type: 'number',
          description: 'Optional specific version ID from list_versions. If omitted during restore_version, automatically restores the immediately previous saved revision!',
        },
        limit: {
          type: 'number',
          description: 'Max versions to return for list_versions (default 8).',
        },
      },
      required: ['action', 'collection', 'docId'],
    },
  },
  {
    name: 'manage_recycle_bin',
    description:
      "Manage this portal's soft-delete Recycle Bin (Dr. Crusher's Healing Wand): list recently deleted Pages, Posts, Products, or Spaces, restore a deleted item in one step, or permanently purge it.",
    input_schema: {
      type: 'object' as const,
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'restore', 'purge'],
          description: 'Action to perform on the portal Recycle Bin.',
        },
        collection: {
          type: 'string',
          enum: ['all', 'pages', 'posts', 'products', 'spaces'],
          description: 'Optional collection filter for action="list".',
        },
        trashId: {
          type: 'string',
          description: 'Trash entry ID from action="list" (required for restore/purge).',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_portal_ops',
    description:
      'Manage portal Site Navigation Menu & Page Hierarchy (list_menu, update_menu — demote items like Contact/Discovery/Join to More, pin items, hide/show items, set maxInline; nest_page — nest a page inside a dropdown under a parent page or move to top level, set navLabel/showInNav/navOrder; reorder_menu — set exact navigation bar order across pages), URL Redirects (301/302), Role x Permission Matrix rules (View/Edit/Manage for Pages, Spaces, Applets), or summarize the portal Site Blueprint.',
    input_schema: {
      type: 'object' as const,
      properties: {
        action: {
          type: 'string',
          enum: [
            'list_menu',
            'update_menu',
            'nest_page',
            'reorder_menu',
            'list_redirects',
            'create_redirect',
            'delete_redirect',
            'set_permission',
            'blueprint_summary',
          ],
          description: 'Portal operations action.',
        },
        page: {
          type: 'string',
          description: 'Target page ID, slug, or title (for nest_page), e.g. "contact", "Join the Crew", or "42".',
        },
        parentPage: {
          type: 'string',
          description: 'Parent page ID, slug, or title to nest under as a dropdown child, or "none"/"root" to promote back to top-level (for nest_page).',
        },
        navOrder: {
          type: 'number',
          description: 'Numeric sort order in the navigation bar (lower numbers appear first, for nest_page).',
        },
        showInNav: {
          type: 'boolean',
          description: 'Whether the page appears in the header navigation (for nest_page).',
        },
        navLabel: {
          type: 'string',
          description: 'Optional shorter display label for this page in the navigation menu (for nest_page).',
        },
        orderedPages: {
          type: 'array',
          items: { type: 'string' },
          description: 'Ordered list of page slugs, titles, or IDs from left to right (for reorder_menu). Assigns clean navOrder values (10, 20, 30...).',
        },
        demoteToMore: {
          type: 'array',
          items: { type: 'string' },
          description: 'Menu labels or URLs to move into the "More" dropdown (for update_menu), e.g. ["Join the Crew", "Contact", "Discovery"] or ["/contact", "/federation/discover"].',
        },
        pinToBar: {
          type: 'array',
          items: { type: 'string' },
          description: 'Menu labels or URLs to pin inline in the top bar (for update_menu).',
        },
        hideFromMenu: {
          type: 'array',
          items: { type: 'string' },
          description: 'Menu labels or URLs to hide completely from the header nav (for update_menu).',
        },
        restoreToMenu: {
          type: 'array',
          items: { type: 'string' },
          description: 'Menu labels or URLs to remove from hidden/demoted lists (for update_menu).',
        },
        maxInline: {
          type: 'number',
          description: 'Max inline top-bar items before collapsing into "More" (default 5, for update_menu).',
        },
        hideMore: {
          type: 'boolean',
          description: 'Whether to hide the "More" dropdown completely on desktop (for update_menu).',
        },
        from: { type: 'string', description: 'Source path starting with / (for create_redirect).' },
        toUrl: { type: 'string', description: 'Destination path or https:// URL (for create_redirect).' },
        note: { type: 'string', description: 'Optional note (for create_redirect).' },
        redirectId: { type: 'string', description: 'Redirect ID (for delete_redirect).' },
        entityName: { type: 'string', enum: ['page', 'space', 'applet'], description: 'For set_permission.' },
        entityId: { type: 'string', description: 'Entity ID (for set_permission).' },
        roleName: { type: 'string', description: 'Role name, e.g. "All Users", "Registered Users", "tenant_member", "tenant_manager".' },
        permissionName: { type: 'string', enum: ['View', 'Edit', 'Manage'], description: 'Permission name.' },
        state: { type: 'string', enum: ['inherit', 'allow', 'deny'], description: 'Desired permission state.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'manage_youtube_thumbnails',
    description:
      'Configure, preview, or recursively update YouTube video thumbnails (e.g. Dashcam videos) with the portal\'s stylized transparent PNG overlay and date-transcribed title banner (`thumbnails.set`), AND localize titles/descriptions into all 20 auto-dubbed languages (`videos.update` `localizations`) so auto-dubbed videos rank in international search.',
    input_schema: {
      type: 'object' as const,
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'configure', 'preview', 'apply_one', 'run_batch', 'localize_one', 'localize_batch'],
          description: 'Action to run.',
        },
        videoId: {
          type: 'string',
          description: '11-character YouTube video ID or URL (required for preview / apply_one).',
        },
        titleOverride: {
          type: 'string',
          description: 'Optional custom headline text for the thumbnail banner.',
        },
        dateBadgeOverride: {
          type: 'string',
          description: 'Optional custom date pill text (e.g. "NOV 20, 2026").',
        },
        overlayUrl: {
          type: 'string',
          description: 'Public URL of the transparent 1280x720 PNG overlay (for configure).',
        },
        titleFilterRegex: {
          type: 'string',
          description: 'Case-insensitive regex to match target video titles (default: "dash\\\\s*cam").',
        },
        showTitleBanner: {
          type: 'boolean',
          description: 'Whether to draw the transcribed date pill and clean title banner.',
        },
        limit: {
          type: 'number',
          description: 'Batch size for run_batch (default 10, max daily quota cap 150).',
        },
        dryRun: {
          type: 'boolean',
          description: 'When true, composites thumbnails without pushing to YouTube.',
        },
        force: {
          type: 'boolean',
          description: 'Re-process videos already marked enhanced in the ledger.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'broadcast_to_members',
    description:
      'Draft, preview, and send an email newsletter or direct broadcast update to portal members, specific Space members, or CRM contacts, with an optional mirror post to Space #announcements. ALWAYS call action="preview" first to show the recipient count and draft to the user, and ONLY call action="send" with confirmed=true after the user explicitly approves sending (Constitutional Article III.2).',
    input_schema: {
      type: 'object' as const,
      properties: {
        action: {
          type: 'string',
          enum: ['preview', 'send'],
          description: 'Use "preview" first to resolve exact recipient count and show the draft; use "send" with confirmed=true only after user approval.',
        },
        audience: {
          type: 'string',
          enum: ['all_members', 'space_members', 'contacts'],
          description: 'Target audience: "all_members" (all active portal members), "space_members" (members of a specific Space), or "contacts" (subscribed CRM contacts). Default: "all_members".',
        },
        spaceId: {
          type: 'string',
          description: 'Optional Space ID or name when audience="space_members" or when alsoPostToSpace=true.',
        },
        subject: {
          type: 'string',
          description: 'Email newsletter / broadcast subject line.',
        },
        body: {
          type: 'string',
          description: 'Broadcast body content (plain text or simple paragraphs — automatically wrapped in a branded HTML email template).',
        },
        alsoPostToSpace: {
          type: 'boolean',
          description: 'When true, also posts the broadcast into the portal/space #announcements channel upon send.',
        },
        replyTo: {
          type: 'string',
          description: 'Optional Reply-To email address.',
        },
        confirmed: {
          type: 'boolean',
          description: 'MUST be true for action="send" after the user has reviewed the preview and confirmed delivery.',
        },
      },
      required: ['action', 'subject', 'body'],
    },
  },
  {
    name: 'compile_photoblog',
    description:
      'Compile non-receipt photos from a portal channel (default #photos, falling back to #media) into a BRAND-NEW Draft Post with a photo gallery. NOTE: If the user is already viewing a Page or Post (see Current Screen Context) and asks to add/append/prune photos in an existing gallery on THIS page or post, ALWAYS use `add_gallery_to_page` (`collection`, `docId`, `mode: "append"`) instead!',
    input_schema: {
      type: 'object' as const,
      properties: {
        stitchVideoId: {
          type: 'string',
          description: 'For an explicitly requested Nimue stitch draft only. Use the 11-character YouTube ID from the user, startIso and endIso for their local day, and maxPhotos 40. New draft only. Never infer an ID.',
        },
        topic: {
          type: 'string',
          description: 'Short description/topic for the photoblog (e.g. "Going to the dog park", "Clearwater sunset cruise").',
        },
        title: {
          type: 'string',
          description: 'Optional explicit title for the post or gallery section.',
        },
        channelSlug: {
          type: 'string',
          description: 'Source channel slug containing the photos (defaults to "photos").',
        },
        startIso: {
          type: 'string',
          description: 'Optional ISO-8601 start timestamp (e.g. "2026-12-06T15:00:00-05:00"). Defaults to start of today.',
        },
        endIso: {
          type: 'string',
          description: 'Optional ISO-8601 end timestamp (e.g. "2026-12-06T16:00:00-05:00"). Defaults to now.',
        },
        existingPostId: {
          type: 'string',
          description: 'Optional existing Post ID to append the photo gallery to instead of creating a new draft post.',
        },
        maxPhotos: {
          type: 'number',
          description: 'Max number of photos to include (1-40, default 20).',
        },
      },
    },
  },
  {
    name: 'manage_video_harvester',
    description:
      'Manage this portal’s Daily Video Harvester & Précis channel filter: list currently tracked YouTube channels, add a channel (by @handle, URL, or UC... ID), remove a channel, update duration/fair-share/exclusion settings, or trigger an immediate harvest.',
    input_schema: {
      type: 'object' as const,
      properties: {
        action: {
          type: 'string',
          enum: ['list_channels', 'add_channel', 'remove_channel', 'update_settings', 'run_now'],
          description: 'Action to perform on this portal’s Video Harvester.',
        },
        channel: {
          type: 'string',
          description: 'For add_channel / remove_channel: YouTube @handle, channel URL, UC... channelId, or channel title.',
        },
        category: {
          type: 'string',
          description: 'Optional category name (and Unlisted YouTube playlist) when adding a channel (e.g. "UAP Clips").',
        },
        maxDurationMinutes: {
          type: 'number',
          description: 'For update_settings: max video duration in minutes (0 = no cap).',
        },
        maxPerChannelPerRun: {
          type: 'number',
          description: 'For update_settings: fair-share round-robin cap per channel per run (1-5).',
        },
        maxVideosPerRun: {
          type: 'number',
          description: 'For update_settings: total videos to harvest per run (1-15).',
        },
        enabled: {
          type: 'boolean',
          description: 'For update_settings: enable or pause the daily harvester for this portal.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'emit_client_directive',
    description:
      'Emit a live client-side UX directive to Nimue or the web app (e.g. navigate to a route, switch active portal, pin/remove a tile on Nimue’s Home Switchboard, open Snap & Camera Sync, refresh cached media/posts, or show a toast).',
    input_schema: {
      type: 'object' as const,
      properties: {
        type: {
          type: 'string',
          enum: [
            'navigate',
            'switch_portal',
            'switchboard_upsert',
            'switchboard_remove',
            'invalidate_cache',
            'open_camera_sync',
            'toast',
          ],
          description: 'Directive type to execute on the client device.',
        },
        route: { type: 'string', description: 'Target route (e.g. "/posts", "/works/read?soul=kjv", "/chat?...").' },
        slug: { type: 'string', description: 'For switch_portal: target portal slug (e.g. "uap", "mlb").' },
        itemText: { type: 'string', description: 'For switchboard_upsert: button label (e.g. "★ #UAP-WIRE").' },
        pane: { type: 'string', enum: ['home', 'settings'], description: 'Target switchboard pane.' },
        span: { type: 'string', enum: ['full', 'half'], description: 'Button width: full (100%) or half (50%).' },
        routeOrId: { type: 'string', description: 'For switchboard_remove: route or item id to unpin.' },
        text: { type: 'string', description: 'For toast: message text.' },
      },
      required: ['type'],
    },
  },
  {
    name: 'trace_clip_origin',
    description:
      'Go one deeper on a harvested/compilation YouTube video post (which may roll up 10–30+ TikTok, Instagram, Reddit, X, or eyewitness clips): traces original posters, @handles, original platforms, earliest sighting dates, and cross-video LCD recurrences across all sub-clips (or a single clipIndex) and persists provenance onto videoMeta.clips[].',
    input_schema: {
      type: 'object' as const,
      properties: {
        postId: {
          type: 'number',
          description: 'Post ID to trace sub-clip provenance on (optional if slug provided).',
        },
        slug: {
          type: 'string',
          description: 'Post slug to trace sub-clip provenance on (optional if postId provided).',
        },
        clipIndex: {
          type: 'number',
          description: 'Optional 0-based clip index to trace a single sub-clip; omit to batch-trace all sub-clips in the video.',
        },
      },
    },
  },
]

export async function executeOqtaneTool(
  toolName: string,
  payload: Payload,
  input: Record<string, unknown>,
  ctx: { tenantId?: number | string; userId?: number | string },
): Promise<string | null> {
  if (toolName === 'manage_scheduled_jobs') {
    return handleManageScheduledJobs(payload, input, ctx)
  }
  if (toolName === 'manage_revisions') {
    return handleManageRevisions(payload, input)
  }
  if (toolName === 'manage_recycle_bin') {
    return handleManageRecycleBin(payload, input, ctx)
  }
  if (toolName === 'manage_portal_ops') {
    return handleManagePortalOps(payload, input, ctx)
  }
  if (toolName === 'manage_youtube_thumbnails') {
    return handleManageYouTubeThumbnails(payload, input, ctx)
  }
  if (toolName === 'broadcast_to_members') {
    return handleBroadcastToMembers(payload, input, ctx)
  }
  if (toolName === 'manage_video_harvester') {
    return handleManageVideoHarvester(payload, input, ctx)
  }
  if (toolName === 'trace_clip_origin') {
    return handleTraceClipOrigin(payload, input, ctx)
  }
  if (toolName === 'emit_client_directive') {
    const dir = input as unknown as ClientDirective
    const marker = encodeClientDirectiveMarker(dir)
    return `Emitted client directive \`${dir.type}\`. Include this exact hidden marker at the end of your reply so the client executes it: ${marker}`
  }
  if (toolName === 'compile_photoblog') {
    const { compilePhotoblog } = await import('@/utilities/photoblogCompiler')
    if (input.stitchVideoId !== undefined && (!ctx.tenantId || typeof input.stitchVideoId !== 'string')) {
      return 'Select a portal and supply a valid YouTube ID first.'
    }
    const res = await compilePhotoblog(payload, {
      stitchVideoId: typeof input.stitchVideoId === 'string' ? input.stitchVideoId : undefined,
      tenantId: ctx.tenantId ?? 1,
      userId: ctx.userId,
      channelSlug: typeof input.channelSlug === 'string' ? input.channelSlug : 'photos',
      startIso: typeof input.startIso === 'string' ? input.startIso : undefined,
      endIso: typeof input.endIso === 'string' ? input.endIso : undefined,
      topic: typeof input.topic === 'string' ? input.topic : undefined,
      title: typeof input.title === 'string' ? input.title : undefined,
      existingPostId:
        typeof input.existingPostId === 'string' || typeof input.existingPostId === 'number'
          ? input.existingPostId
          : undefined,
      maxPhotos: typeof input.maxPhotos === 'number' ? input.maxPhotos : 20,
    })
    if (!res.ok) {
      return `Could not compile photoblog: ${res.error || 'No matching photos found.'}`
    }
    return res.mode === 'appended_to_post'
      ? `Appended ${res.photoCount} photo(s) from #${res.channelUsed} to post "${res.title}" (ID ${res.postId}). Review & publish at ${res.editUrl}`
      : `Created draft photoblog "${res.title}" with ${res.photoCount} photo(s) from #${res.channelUsed} (ID ${res.postId}). Review & publish at ${res.editUrl}`
  }
  return null
}

async function handleManageVideoHarvester(
  payload: Payload,
  input: Record<string, unknown>,
  ctx: { tenantId?: number | string },
): Promise<string> {
  const tenantId = Number(ctx.tenantId ?? 1)
  const action = String(input.action || 'list_channels').trim()
  const {
    getHarvesterConfig,
    getLastHarvesterReceipt,
    runVideoHarvesterForTenant,
    saveHarvesterConfig,
  } = await import('@/lib/youtube/videoHarvester')

  const cfg = await getHarvesterConfig(payload, tenantId)

  if (action === 'list_channels') {
    const receipt = await getLastHarvesterReceipt(payload, tenantId)
    const chLines =
      cfg.channels.length === 0
        ? ['(No channels configured yet)']
        : cfg.channels.map(
            (c, i) => `${i + 1}. **${c.title || c.channelId}** (\`${c.channelId}\`) — Category: ${c.category || cfg.defaultCategory}`,
          )
    const durStr = cfg.maxDurationSeconds ? `${Math.round(cfg.maxDurationSeconds / 60)} min` : 'No cap'
    return [
      `📡 **Video Harvester Config** (Tenant #${tenantId} · ${cfg.enabled ? 'ENABLED' : 'PAUSED'})`,
      `Limits: max ${cfg.maxVideosPerRun} videos/run · fair-share ${cfg.maxPerChannelPerRun}/channel · duration cap ${durStr}`,
      `Tracked Channels (${cfg.channels.length}):`,
      ...chLines,
      receipt ? `\nLast Run (${receipt.status}): ${receipt.summary}` : '',
    ]
      .filter(Boolean)
      .join('\n')
  }

  if (action === 'add_channel') {
    const raw = String(input.channel || '').trim()
    if (!raw) return 'Please provide a YouTube @handle, channel URL, or UC... channelId.'
    let channelId = raw
    let title = raw
    if (!/^UC[a-zA-Z0-9_-]{20,}$/.test(raw)) {
      const { resolveYouTubeChannel } = await import('@/utilities/youtubeChannelResolver')
      const resolved = await resolveYouTubeChannel(raw, { videoLimit: 1, timeoutMs: 8000 })
      if (!resolved?.channelId) {
        return `Could not resolve YouTube channel "${raw}". Try passing the full channel URL or UC... ID.`
      }
      channelId = resolved.channelId
      title = resolved.title || raw
    }
    if (cfg.channels.some((c) => c.channelId === channelId)) {
      return `Channel **${title}** (\`${channelId}\`) is already in this portal's harvester filter.`
    }
    const category =
      typeof input.category === 'string' && input.category.trim()
        ? input.category.trim()
        : cfg.defaultCategory
    const updated = await saveHarvesterConfig(payload, tenantId, {
      channels: [...cfg.channels, { channelId, title, category }],
    })
    return `Added **${title}** (\`${channelId}\`) under **${category}**. Harvester now tracks ${updated.channels.length} channel(s).`
  }

  if (action === 'remove_channel') {
    const needle = String(input.channel || '').trim().toLowerCase()
    if (!needle) return 'Please specify the channel title, @handle, or UC... ID to remove.'
    const cleanNeedle = needle.replace(/^@/, '')
    const before = cfg.channels.length
    const remaining = cfg.channels.filter((c) => {
      const idMatch = c.channelId.toLowerCase() === needle
      const titleMatch = (c.title || '').toLowerCase().includes(cleanNeedle)
      return !idMatch && !titleMatch
    })
    if (remaining.length === before) {
      return `No tracked channel matched "${input.channel}". Use \`list_channels\` to inspect current channels.`
    }
    await saveHarvesterConfig(payload, tenantId, { channels: remaining })
    return `Removed ${before - remaining.length} channel(s) matching "${input.channel}". ${remaining.length} channel(s) remain.`
  }

  if (action === 'update_settings') {
    const patch: Record<string, unknown> = {}
    if (typeof input.enabled === 'boolean') patch.enabled = input.enabled
    if (typeof input.maxVideosPerRun === 'number') patch.maxVideosPerRun = input.maxVideosPerRun
    if (typeof input.maxPerChannelPerRun === 'number') patch.maxPerChannelPerRun = input.maxPerChannelPerRun
    if (typeof input.maxDurationMinutes === 'number') {
      patch.maxDurationSeconds = input.maxDurationMinutes > 0 ? Math.round(input.maxDurationMinutes * 60) : null
    }
    const updated = await saveHarvesterConfig(payload, tenantId, patch)
    return `Updated Harvester settings: enabled=${updated.enabled}, maxVideos=${updated.maxVideosPerRun}, maxPerChannel=${updated.maxPerChannelPerRun}, maxDuration=${updated.maxDurationSeconds ? `${Math.round(updated.maxDurationSeconds / 60)}m` : 'none'}.`
  }

  if (action === 'run_now') {
    const receipt = await runVideoHarvesterForTenant(payload, tenantId, { manual: true })
    return `Harvester run (${receipt.status}): ${receipt.summary}`
  }

  return `Unknown action "${action}". Valid actions: list_channels, add_channel, remove_channel, update_settings, run_now.`
}

async function handleManageScheduledJobs(
  payload: Payload,
  input: Record<string, unknown>,
  ctx: { tenantId?: number | string; userId?: number | string },
): Promise<string> {
  const action = String(input.action || 'list')
  const tenantId = ctx.tenantId ?? 1

  if (action === 'list_processors') {
    const { JOB_PROCESSOR_TYPES } = await import('@/utilities/scheduledJobs')
    const lines = JOB_PROCESSOR_TYPES.map(
      (p) => `- **${p.processorType}** (${p.label} · ${p.scope} scope): ${p.description}`,
    )
    return `Available Automation Processor Types (${JOB_PROCESSOR_TYPES.length}):\n${lines.join('\n')}`
  }

  if (action === 'create_automation') {
    const {
      buildDynamicJobView,
      getJobProcessorDef,
      resolveIntervalMinutes: resolveMins,
    } = await import('@/utilities/scheduledJobs')
    const { loadDynamicJobInstances } = await import('@/endpoints/jobs-ops')
    const { sanitizeHarvesterProfileId, saveHarvesterConfig } = await import('@/lib/youtube/videoHarvester')
    const { setJsonSetting } = await import('@/services/SettingService')

    const procType = String(input.processorType || 'daily-digest').trim()
    const proc = getJobProcessorDef(procType)
    if (!proc) return `Unknown processorType "${procType}". Use daily-digest, liked-videos-harvest, or youtube-channel-sync.`
    const name = String(input.name || '').trim()
    if (!name) return 'Please provide a `name` for the new automation (e.g. "Paranormal Digest").'

    const list = await loadDynamicJobInstances(payload, tenantId)
    const baseSlug = sanitizeHarvesterProfileId(name)
    const uniqueSlug =
      baseSlug === 'default' || list.some((i) => i.profileId === baseSlug)
        ? `${baseSlug}-${Date.now().toString(36).slice(-4)}`
        : baseSlug
    const resolved = resolveMins({ preset: input.preset, intervalMinutes: input.intervalMinutes })
    const intervalMinutes = resolved && resolved > 0 ? resolved : proc.defaultIntervalMinutes

    const instance = {
      id: `inst:${proc.processorType}:${uniqueSlug}`,
      processorType: proc.processorType,
      name,
      description: proc.description,
      scope: proc.scope,
      tenantId: Number(tenantId),
      profileId: uniqueSlug,
      enabled: true,
      intervalMinutes,
      lastRunAt: null,
      lastStatus: 'idle' as const,
      lastDurationMs: null,
      lastSummary: null,
      runCount: 0,
      lastRunBy: null,
      createdAt: new Date().toISOString(),
    }

    await saveHarvesterConfig(
      payload,
      tenantId,
      {
        profileId: uniqueSlug,
        profileName: name,
        enabled: true,
        precisCategoryName: name,
        includeLikedVideos: proc.processorType === 'liked-videos-harvest',
        channels: [],
        searchQueries: [],
      },
      uniqueSlug,
    )
    await setJsonSetting(
      payload,
      { entityName: 'ScheduledJobs', entityId: 'instances', tenantId: Number(tenantId) },
      'list',
      [instance, ...list],
      { isPrivate: false },
    )
    const view = buildDynamicJobView(instance)
    return `Created scheduled automation **${view.name}** (\`${view.id}\` · ${proc.label} · ${view.scheduleLabel}). Configure its channels & filters under **Settings → Scheduled Jobs**.`
  }

  if (action === 'delete_automation') {
    const { isDynamicJobId } = await import('@/utilities/scheduledJobs')
    const { loadDynamicJobInstances } = await import('@/endpoints/jobs-ops')
    const { setJsonSetting } = await import('@/services/SettingService')

    const jobId = String(input.jobId || '').trim()
    if (!jobId || !isDynamicJobId(jobId)) {
      return 'Provide a valid dynamic automation `jobId` (starts with `inst:`). Run action="list" to see IDs.'
    }
    const list = await loadDynamicJobInstances(payload, tenantId)
    const found = list.find((i) => i.id === jobId)
    if (!found) return `Automation "${jobId}" not found on this portal.`
    await setJsonSetting(
      payload,
      { entityName: 'ScheduledJobs', entityId: 'instances', tenantId: Number(tenantId) },
      'list',
      list.filter((i) => i.id !== jobId),
      { isPrivate: false },
    )
    return `Removed scheduled automation **${found.name}** (\`${jobId}\`).`
  }

  if (action === 'list') {
    const { buildDynamicJobView } = await import('@/utilities/scheduledJobs')
    const { loadDynamicJobInstances } = await import('@/endpoints/jobs-ops')
    const saved = await getSettings(payload, JOBS_SCOPE, { includePrivate: true })
    const latest = await getSetting(payload,JOBS_SCOPE,'guardian-seo')
    const builtIn = mergeJobStates(saved)
    const dynamic = (await loadDynamicJobInstances(payload, tenantId)).map(buildDynamicJobView)
    const jobs = [...dynamic, ...builtIn]
    const lines = jobs.map(
      (j) =>
        `- **${j.id}** (${j.name}${j.isDynamic ? ' · Custom' : ''}) · ${j.enabled ? 'Enabled' : 'Paused'} · ${j.scheduleLabel} · Last: ${j.lastStatus}${j.lastDurationMs != null ? ` (${formatDurationMs(j.lastDurationMs)})` : ''}`,
    )
    if (latest) lines.push('Guardian daily SEO review (recommendations only) '+latest)
    return `Scheduled Jobs (${jobs.length}):\n${lines.join('\n')}`
  }

  if (action === 'toggle') {
    const jobId = String(input.jobId || '').trim()
    const def = getScheduledJobDef(jobId)
    if (!def) return `Unknown job "${jobId}". Run action="list" to see valid job IDs.`
    if (typeof input.enabled !== 'boolean') return '`enabled` (true/false) is required.'
    const raw = await getSetting(payload, JOBS_SCOPE, `job:${def.id}`)
    const current = parseJobState(raw, def)
    await setSetting(
      payload,
      { ...JOBS_SCOPE, tenantId },
      `job:${def.id}`,
      JSON.stringify({ ...current, enabled: input.enabled }),
      { isPrivate: true },
    )
    return `Scheduled job **${def.id}** (${def.name}) is now **${input.enabled ? 'Enabled' : 'Paused'}**.`
  }

  if (action === 'set_schedule') {
    const jobId = String(input.jobId || '').trim()
    const def = getScheduledJobDef(jobId)
    if (!def) return `Unknown job "${jobId}". Run action="list" to see valid job IDs.`
    const resolved = resolveIntervalMinutes({
      preset: input.preset,
      intervalMinutes: input.intervalMinutes,
    })
    if (resolved === null) {
      return 'Provide a valid `preset` (5m, 10m, 15m, 30m, hourly, 6h, 12h, daily, weekly, default) or `intervalMinutes` (5..43200).'
    }
    const nextInterval = resolved === 0 ? null : resolved
    const raw = await getSetting(payload, JOBS_SCOPE, `job:${def.id}`)
    const current = parseJobState(raw, def)
    const nextState = { ...current, intervalMinutes: nextInterval }
    await setSetting(
      payload,
      { ...JOBS_SCOPE, tenantId },
      `job:${def.id}`,
      JSON.stringify(nextState),
      { isPrivate: true },
    )
    const view = buildJobView(def, nextState)
    return `Scheduled job **${def.id}** (${def.name}) cadence updated to **${view.scheduleLabel}** (${view.effectiveIntervalMinutes} min${nextInterval === null ? ', restored to default' : ''}). Changes take effect immediately on the next cron tick.`
  }

  const jobId = action === 'prune_logs' ? 'log-consolidate' : String(input.jobId || '').trim()
  const def = getScheduledJobDef(jobId)
  const handler = def ? await loadJobHandler(jobId) : null
  if (!def || !handler) return `Unknown job "${jobId}". Run action="list" to see valid job IDs.`

  const secret = process.env.CRON_SECRET || ''
  const url = new URL(def.endpointPath, 'http://localhost')
  if (action === 'prune_logs' && input.pruneBotsNow !== false) {
    url.searchParams.set('pruneBotsNow', 'true')
  }
  if (secret) url.searchParams.set('key', secret)

  const startedAt = Date.now()
  const syntheticReq = {
    payload,
    url: url.toString(),
    method: def.method,
    headers: new Headers(secret ? { authorization: `Bearer ${secret}` } : {}),
    user: ctx.userId ? { id: ctx.userId, roles: ['super_admin'] } : undefined,
    json: async () => ({}),
  }

  try {
    const res = await handler(syntheticReq as never)
    const text = await res.text().catch(() => '')
    const durationMs = Date.now() - startedAt
    const summary = summarizeJobResponse(res.status, text)

    const raw = await getSetting(payload, JOBS_SCOPE, `job:${def.id}`)
    const current = parseJobState(raw, def)
    await setSetting(
      payload,
      { ...JOBS_SCOPE, tenantId },
      `job:${def.id}`,
      JSON.stringify({
        ...current,
        lastRunAt: new Date().toISOString(),
        lastStatus: res.ok ? 'ok' : 'error',
        lastDurationMs: durationMs,
        lastSummary: summary,
        runCount: current.runCount + 1,
        lastRunBy: 'LEO',
      }),
      { isPrivate: true },
    )
    return `Ran **${def.id}** in ${formatDurationMs(durationMs)} — ${summary}`
  } catch (err) {
    return `Failed running **${def.id}**: ${err instanceof Error ? err.message : String(err)}`
  }
}

async function handleManageRevisions(
  payload: Payload,
  input: Record<string, unknown>,
): Promise<string> {
  const collection: 'pages' | 'posts' = input.collection === 'posts' ? 'posts' : 'pages'
  const action = String(input.action || 'list_versions').trim()
  const docId = Number(input.docId)
  if (!Number.isFinite(docId) || docId <= 0) {
    return 'Please provide a valid `docId` for the Page or Post.'
  }

  const limit = Math.max(2, Math.min(20, Number(input.limit) || 8))
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const versionsRes = (await (payload.findVersions as any)({
    collection,
    where: { parent: { equals: docId } },
    sort: '-updatedAt',
    limit,
    depth: 0,
    overrideAccess: true,
  })) as { docs?: Array<{ id: number | string; updatedAt?: string; version?: { title?: string; _status?: string } }> }

  const docs = versionsRes?.docs || []
  if (docs.length === 0) {
    return `No saved revision history found for ${collection} #${docId}.`
  }

  if (action === 'list_versions') {
    const lines = docs.map(
      (v, idx) =>
        `${idx === 0 ? '● (latest)' : `○`} **Version ${v.id}** · ${v.updatedAt ? new Date(v.updatedAt).toLocaleString() : 'unknown time'} · "${v.version?.title || 'Untitled'}" (${v.version?._status || 'draft'})`,
    )
    return `Revision history for ${collection} #${docId} (${docs.length} shown):\n${lines.join('\n')}`
  }

  // restore_version — use explicit versionId or fall back to docs[1] (the immediately previous take)
  let targetVersionId: number | string | null =
    input.versionId != null && String(input.versionId).trim() !== ''
      ? /^\d+$/.test(String(input.versionId))
        ? Number(input.versionId)
        : String(input.versionId)
      : null

  if (targetVersionId == null) {
    if (docs.length < 2) {
      return `Only 1 revision exists for ${collection} #${docId} — nothing older to revert to.`
    }
    targetVersionId = docs[1]!.id
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (payload.restoreVersion as any)({
    collection,
    id: targetVersionId,
    overrideAccess: true,
  })

  const marker = encodeClientDirectiveMarker({ type: 'refresh_page', reason: 'version_restored' })
  return `Reverted ${collection} #${docId} back to **Version ${targetVersionId}** ✓ (refreshing your view now).${marker}`
}

async function handleManageRecycleBin(
  payload: Payload,
  input: Record<string, unknown>,
  ctx: { tenantId?: number | string },
): Promise<string> {
  const tenantId = ctx.tenantId
  if (tenantId == null) return 'No portal context available for Recycle Bin.'
  const action = String(input.action || 'list')

  if (action === 'list') {
    const rawCol = String(input.collection || 'all')
    const filter: RecycleCollection | 'all' =
      rawCol === 'all' || VALID_RECYCLE_COLLECTIONS.has(rawCol)
        ? (rawCol as RecycleCollection | 'all')
        : 'all'
    const items = await listRecycleBinEntries(payload, tenantId, filter)
    if (items.length === 0) return 'The Recycle Bin is empty for this portal.'
    const lines = items
      .slice(0, 20)
      .map((i) => `- \`${i.trashId}\` · **${i.title}** (${i.collection}${i.slug ? `, /${i.slug}` : ''}) · deleted ${i.deletedAt}`)
    return `Recycle Bin (${items.length} item${items.length !== 1 ? 's' : ''}):\n${lines.join('\n')}`
  }

  const trashId = String(input.trashId || '').trim()
  if (!trashId) return '`trashId` is required. Call action="list" first to get the trashId.'

  const entry = await getRecycleBinEntry(payload, tenantId, trashId)
  if (!entry) return `No Recycle Bin item found with trashId "${trashId}" in this portal.`

  if (action === 'purge') {
    await deleteRecycleBinEntry(payload, tenantId, trashId)
    return `Permanently purged "${entry.title}" (${entry.collection}) from the Recycle Bin.`
  }

  // Restore (Dr. Crusher's Healing Wand)
  let slugSuffix: string | undefined
  if (entry.slug) {
    const dup = await payload.find({
      collection: entry.collection,
      where: { and: [{ tenant: { equals: tenantId } }, { slug: { equals: entry.slug } }] },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    if ((dup.docs || []).length > 0) {
      slugSuffix = `restored-${Date.now().toString(36).slice(-4)}`
    }
  }
  const restoreData = sanitizeDocForRestore(entry.doc, tenantId, { slugSuffix })
  const created = (await payload.create({
    collection: entry.collection,
    data: restoreData as never,
    overrideAccess: true,
  })) as { id: string | number; slug?: string }

  await deleteRecycleBinEntry(payload, tenantId, trashId)
  return `Restored **${entry.title}** back to \`${entry.collection}\` (new ID: ${created.id}${created.slug ? `, /${created.slug}` : ''}).`
}

async function handleManagePortalOps(
  payload: Payload,
  input: Record<string, unknown>,
  ctx: { tenantId?: number | string },
): Promise<string> {
  const tenantId = ctx.tenantId
  if (tenantId == null) return 'No portal context available.'
  const tenantVal = typeof tenantId === 'string' && /^\d+$/.test(tenantId) ? Number(tenantId) : tenantId
  const action = String(input.action || '')

  if (action === 'list_redirects') {
    const res = await payload.find({
      collection: 'redirects' as never,
      where: { tenant: { equals: tenantVal } } as never,
      limit: 50,
      depth: 0,
      sort: '-updatedAt',
      overrideAccess: true,
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const docs = (res.docs || []) as any[]
    if (docs.length === 0) return 'No URL redirects are configured for this portal yet.'
    return `URL Redirects (${res.totalDocs}):\n${docs
      .map((d) => `- #${d.id}: \`${d.from}\` → \`${d.to}\`${d.enabled === false ? ' (paused)' : ''}`)
      .join('\n')}`
  }

  if (action === 'create_redirect') {
    const from = normalizeRedirectFrom(String(input.from || ''))
    const toUrl = String(input.toUrl || '').trim()
    if (!from) return 'Provide a valid `from` path starting with `/`.'
    if (!isValidRedirectTarget(toUrl)) return 'Provide a valid `toUrl` (relative `/path` or `https://...`).'
    const created = (await payload.create({
      collection: 'redirects' as never,
      data: {
        tenant: tenantVal,
        from,
        to: toUrl,
        enabled: true,
        ...(input.note ? { note: String(input.note).slice(0, 200) } : {}),
      } as never,
      overrideAccess: true,
    })) as { id: string | number }
    return `Created 301 redirect #${created.id}: \`${from}\` → \`${toUrl}\`.`
  }

  if (action === 'delete_redirect') {
    const rid = input.redirectId
    if (!rid) return '`redirectId` is required.'
    const existing = await payload.find({
      collection: 'redirects' as never,
      where: {
        and: [
          { id: { equals: /^\d+$/.test(String(rid)) ? Number(rid) : String(rid) } },
          { tenant: { equals: tenantVal } },
        ],
      } as never,
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    if ((existing.docs || []).length === 0) return `Redirect #${String(rid)} not found in this portal.`
    await payload.delete({
      collection: 'redirects' as never,
      id: (existing.docs[0] as { id: string | number }).id,
      overrideAccess: true,
    })
    return `Deleted redirect #${String(rid)}.`
  }

  if (action === 'set_permission') {
    const entityName = String(input.entityName || '')
    const entityId = String(input.entityId || '').trim()
    const roleName = String(input.roleName || '').trim()
    const permissionName = String(input.permissionName || '').trim()
    const state = String(input.state || '').trim()
    if (!VALID_ENTITY_NAMES.has(entityName)) return `Invalid entityName: ${entityName}`
    if (!entityId) return '`entityId` is required.'
    if (!VALID_ROLES.has(roleName)) return `Invalid roleName: ${roleName}`
    if (!VALID_PERMISSIONS.has(permissionName)) return `Invalid permissionName: ${permissionName}`
    if (state !== 'inherit' && state !== 'allow' && state !== 'deny') return '`state` must be inherit, allow, or deny.'

    const existing = await payload.find({
      collection: 'permissions',
      where: {
        and: [
          { tenant: { equals: tenantVal } },
          { entityName: { equals: entityName } },
          { entityId: { equals: entityId } },
          { roleName: { equals: roleName } },
          { permissionName: { equals: permissionName } },
        ],
      },
      limit: 5,
      depth: 0,
      overrideAccess: true,
    })
    if (state === 'inherit') {
      for (const doc of existing.docs as Array<{ id: string | number }>) {
        await payload.delete({ collection: 'permissions', id: doc.id, overrideAccess: true })
      }
      return `Reset permission ${entityName}:${entityId} · ${roleName} · ${permissionName} back to **inherit (default)**.`
    }
    const isAuthorized = state === 'allow'
    const first = existing.docs?.[0] as { id: string | number } | undefined
    if (first) {
      await payload.update({ collection: 'permissions', id: first.id, data: { isAuthorized }, overrideAccess: true })
    } else {
      await payload.create({
        collection: 'permissions',
        data: { tenant: tenantVal, entityName, entityId, roleName, permissionName, isAuthorized } as never,
        overrideAccess: true,
      })
    }
    return `Updated permission ${entityName}:${entityId} · ${roleName} · ${permissionName} → **${state.toUpperCase()}**.`
  }

  if (action === 'blueprint_summary') {
    const [pagesCount, spacesCount, connectorsCount] = await Promise.all([
      payload.count({ collection: 'pages', where: { tenant: { equals: tenantVal } }, overrideAccess: true }),
      payload.count({ collection: 'spaces', where: { tenant: { equals: tenantVal } }, overrideAccess: true }),
      payload.count({ collection: 'connectors', where: { tenant: { equals: tenantVal } }, overrideAccess: true }),
    ])
    return `Portal Blueprint Ready: ${pagesCount.totalDocs} pages, ${spacesCount.totalDocs} spaces, ${connectorsCount.totalDocs} connectors. Download or clone the full JSON at /dashboard/admin/templates.`
  }

  if (
    action === 'list_menu' ||
    action === 'update_menu' ||
    action === 'nest_page' ||
    action === 'reorder_menu'
  ) {
    const [current, pagesRes] = await Promise.all([
      getNavOverrides(payload, tenantVal),
      payload.find({
        collection: 'pages',
        where: { tenant: { equals: tenantVal } },
        limit: 200,
        depth: 0,
        overrideAccess: true,
      }),
    ])

    const pages = (pagesRes.docs || []) as Array<{
      id: string | number
      title?: string
      slug?: string
      navLabel?: string | null
      showInNav?: boolean | null
      parent?: unknown
      navOrder?: number | null
    }>

    const findPage = (raw: string) => {
      const trimmed = raw.trim()
      if (!trimmed) return undefined
      const noSlash = trimmed.replace(/^\/+/, '').toLowerCase()
      return pages.find(
        (p) =>
          String(p.id) === trimmed ||
          (p.slug && p.slug.trim().toLowerCase() === noSlash) ||
          (p.navLabel && p.navLabel.trim().toLowerCase() === trimmed.toLowerCase()) ||
          (p.title && p.title.trim().toLowerCase() === trimmed.toLowerCase()),
      )
    }

    if (action === 'nest_page') {
      const pageRef = String(input.page || '').trim()
      if (!pageRef) return '`page` (ID, slug, or title) is required for action="nest_page".'
      const target = findPage(pageRef)
      if (!target) return `Page "${pageRef}" not found in this portal. Run action="list_menu" to see available pages.`

      const patch: Record<string, unknown> = {}
      let parentSummary = ''

      if ('parentPage' in input && input.parentPage !== undefined) {
        const rawParent = String(input.parentPage ?? '').trim()
        if (!rawParent || rawParent.toLowerCase() === 'none' || rawParent.toLowerCase() === 'root') {
          patch.parent = null
          parentSummary = 'moved to top-level navigation'
        } else {
          const parentDoc = findPage(rawParent)
          if (!parentDoc) {
            return `Parent page "${rawParent}" not found in this portal. Run action="list_menu" to see available pages.`
          }
          const graph = pages.map((p) => ({ id: p.id, parent: normalizeParentId(p.parent) }))
          if (wouldCreateCycle(graph, target.id, parentDoc.id)) {
            return `Cannot nest "${target.title || target.slug}" under "${parentDoc.title || parentDoc.slug}" — that would create a circular menu hierarchy.`
          }
          patch.parent = parentDoc.id
          parentSummary = `nested under **${parentDoc.navLabel || parentDoc.title || parentDoc.slug}**`
        }
      }

      if (typeof input.navOrder === 'number' && Number.isFinite(input.navOrder)) {
        patch.navOrder = Math.round(input.navOrder)
      }
      if (typeof input.showInNav === 'boolean') {
        patch.showInNav = input.showInNav
      }
      if (typeof input.navLabel === 'string') {
        patch.navLabel = input.navLabel.trim().slice(0, 80) || null
      }

      if (Object.keys(patch).length === 0) {
        return 'Provide at least one field to update: `parentPage`, `navOrder`, `showInNav`, or `navLabel`.'
      }

      await payload.update({
        collection: 'pages',
        id: target.id,
        data: patch as never,
        depth: 0,
        overrideAccess: true,
      })

      const parts: string[] = []
      if (parentSummary) parts.push(parentSummary)
      if ('navOrder' in patch) parts.push(`navOrder=${String(patch.navOrder)}`)
      if ('showInNav' in patch) parts.push(`showInNav=${String(patch.showInNav)}`)
      if ('navLabel' in patch) parts.push(`navLabel="${String(patch.navLabel ?? '')}"`)
      return `Updated navigation for **${target.navLabel || target.title || target.slug}** (#${target.id}): ${parts.join(', ')}. Changes are live on the header menu.`
    }

    if (action === 'reorder_menu') {
      const rawList = Array.isArray(input.orderedPages)
        ? input.orderedPages.map((v) => String(v).trim()).filter(Boolean)
        : []
      if (rawList.length === 0) {
        return 'Provide a non-empty `orderedPages` array of page slugs, titles, or IDs for action="reorder_menu".'
      }

      const matched: Array<{ page: (typeof pages)[number]; order: number }> = []
      const missing: string[] = []
      const seen = new Set<string>()
      let order = 10

      for (const ref of rawList) {
        const doc = findPage(ref)
        if (!doc) {
          missing.push(ref)
          continue
        }
        if (seen.has(String(doc.id))) continue
        seen.add(String(doc.id))
        matched.push({ page: doc, order })
        order += 10
      }

      if (matched.length === 0) {
        return `None of the requested pages were found (${missing.join(', ')}). Run action="list_menu" first.`
      }

      for (const item of matched) {
        await payload.update({
          collection: 'pages',
          id: item.page.id,
          data: { navOrder: item.order } as never,
          depth: 0,
          overrideAccess: true,
        })
      }

      const orderSummary = matched
        .map((m) => `${m.order}. **${m.page.navLabel || m.page.title || m.page.slug}**`)
        .join(' → ')
      const warn = missing.length ? ` (Not found: ${missing.join(', ')})` : ''
      return `Reordered ${matched.length} menu page(s): ${orderSummary}.${warn} Changes are live on the header bar.`
    }

    // Map friendly labels (e.g. "Discovery", "Contact", "Join the Crew", "Book Us") to URLs
    const KNOWN_DERIVED: Record<string, string> = {
      home: '/',
      posts: '/posts',
      videos: '/videos',
      shows: '/shows',
      episodes: '/episodes',
      shop: '/shop',
      store: '/shop',
      events: '/events',
      book: '/book',
      'book us': '/book',
      donate: '/donate',
      giving: '/donate',
      discovery: '/federation/discover',
      discover: '/federation/discover',
      works: '/works',
      spaces: '/dashboard/spaces',
      support: '/support',
      'join the crew': '/support',
      join: '/support',
      contact: '/contact',
      'contact us': '/contact',
    }

    const resolveMenuUrl = (raw: string): string => {
      const trimmed = raw.trim()
      if (!trimmed) return ''
      if (trimmed.startsWith('/')) return trimmed.toLowerCase()
      const lower = trimmed.toLowerCase()
      // Match against portal's actual CMS pages first
      const pageMatch = pages.find(
        (p) =>
          (p.navLabel && p.navLabel.trim().toLowerCase() === lower) ||
          (p.title && p.title.trim().toLowerCase() === lower) ||
          (p.slug && p.slug.trim().toLowerCase() === lower),
      )
      if (pageMatch?.slug) {
        return pageMatch.slug === 'home' ? '/' : `/${pageMatch.slug}`
      }
      if (KNOWN_DERIVED[lower]) return KNOWN_DERIVED[lower]
      return `/${lower.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`
    }

    if (action === 'list_menu') {
      const byId = new Map(pages.map((p) => [String(p.id), p]))
      const sortedPages = [...pages].sort((a, b) => {
        const ao = typeof a.navOrder === 'number' ? a.navOrder : 9999
        const bo = typeof b.navOrder === 'number' ? b.navOrder : 9999
        return ao - bo || String(a.title || '').localeCompare(String(b.title || ''))
      })
      const pageLines = sortedPages.slice(0, 40).map((p) => {
        const parentId = normalizeParentId(p.parent)
        const parentDoc = parentId ? byId.get(String(parentId)) : undefined
        const parentTag = parentDoc ? ` ↳ under **${parentDoc.navLabel || parentDoc.title || parentDoc.slug}**` : ''
        const orderTag = typeof p.navOrder === 'number' ? ` · order:${p.navOrder}` : ''
        const hiddenTag = p.showInNav === false ? ' · [hidden from nav]' : ''
        return `- #${p.id} ${p.navLabel || p.title || p.slug} (\`${p.slug === 'home' ? '/' : `/${p.slug}`}\`)${parentTag}${orderTag}${hiddenTag}`
      })
      return [
        `Site Navigation Menu Settings (maxInline: ${current.maxInline ?? 5}, hideMore: ${Boolean(current.hideMore)}):`,
        `- **Pinned inline**: ${current.pinned.length ? current.pinned.join(', ') : '(none)'}`,
        `- **Demoted to More**: ${current.demoted?.length ? current.demoted.join(', ') : '(none)'}`,
        `- **Hidden**: ${current.hidden.length ? current.hidden.join(', ') : '(none)'}`,
        '',
        `Portal Pages (${sortedPages.length}):`,
        ...pageLines,
      ].join('\n')
    }

    const toUrls = (val: unknown): string[] =>
      Array.isArray(val) ? val.map((v) => resolveMenuUrl(String(v))).filter(Boolean) : []

    const demoteAdd = toUrls(input.demoteToMore)
    const pinAdd = toUrls(input.pinToBar)
    const hideAdd = toUrls(input.hideFromMenu)
    const restore = new Set(toUrls(input.restoreToMenu))

    const hiddenSet = new Set(current.hidden.filter((u) => !restore.has(u)))
    const demotedSet = new Set((current.demoted ?? []).filter((u) => !restore.has(u)))
    const pinnedSet = new Set(current.pinned)

    for (const u of demoteAdd) {
      demotedSet.add(u)
      pinnedSet.delete(u)
      hiddenSet.delete(u)
    }
    for (const u of pinAdd) {
      pinnedSet.add(u)
      demotedSet.delete(u)
      hiddenSet.delete(u)
    }
    for (const u of hideAdd) {
      hiddenSet.add(u)
      pinnedSet.delete(u)
      demotedSet.delete(u)
    }

    const saved = await setNavOverrides(
      payload,
      tenantVal,
      {
        hidden: Array.from(hiddenSet),
        pinned: Array.from(pinnedSet),
        demoted: Array.from(demotedSet),
        ...(typeof input.maxInline === 'number' && Number.isFinite(input.maxInline)
          ? { maxInline: Math.max(0, Math.min(10, Math.floor(input.maxInline))) }
          : {}),
        ...(typeof input.hideMore === 'boolean' ? { hideMore: input.hideMore } : {}),
      },
      { replace: true },
    )

    return `Updated site navigation menu! Inline cap: **${saved.maxInline ?? 5}**. Demoted to More: ${saved.demoted?.length ? saved.demoted.join(', ') : '(none)'}. Pinned: ${saved.pinned.length ? saved.pinned.join(', ') : '(none)'}. Hidden: ${saved.hidden.length ? saved.hidden.join(', ') : '(none)'}. Changes are live immediately on the header bar.`
  }

  return `Unsupported manage_portal_ops action: "${action}".`
}

async function handleManageYouTubeThumbnails(
  payload: Payload,
  input: Record<string, unknown>,
  ctx: { tenantId?: number | string },
): Promise<string> {
  const tenantId = Number(ctx.tenantId ?? 1)
  const action = String(input.action || 'status')
  const { getYouTubeConnectionStatus } = await import('@/lib/youtube/youtubeOAuth')
  const {
    enhanceSingleVideoThumbnail,
    extractYouTubeVideoId,
    getThumbnailEnhancerConfig,
    getThumbnailEnhancerLedger,
    runDashcamThumbnailBatch,
    saveThumbnailEnhancerConfig,
  } = await import('@/lib/youtube/thumbnailEnhancer')

  if (action === 'status') {
    const [yt, cfg, ledger] = await Promise.all([
      getYouTubeConnectionStatus(payload, tenantId),
      getThumbnailEnhancerConfig(payload, tenantId),
      getThumbnailEnhancerLedger(payload, tenantId),
    ])
    const today = new Date().toISOString().slice(0, 10)
    const usedToday = ledger.dailyCountDate === today ? ledger.dailyCount || 0 : 0
    return [
      `YouTube Thumbnail Enhancer (Tenant #${tenantId}):`,
      `- **YouTube OAuth**: ${yt.connected ? `Connected (${yt.channelTitle || yt.channelId} · ${yt.connectedEmail || 'ok'})` : 'Not connected'}`,
      `- **Overlay PNG**: ${cfg.overlayUrl || (cfg.overlayMediaId ? `Media #${cfg.overlayMediaId}` : '(not configured)')}`,
      `- **Title Filter**: \`${cfg.titleFilterRegex || 'dash\\s*cam'}\` (Exclude Shorts: ${cfg.excludeShorts !== false}, Title Banner: ${cfg.showTitleBanner !== false})`,
      `- **Progress**: ${Object.keys(ledger.processed || {}).length} enhanced total · ${usedToday}/${cfg.maxPerDay || 150} used today`,
    ].join('\n')
  }

  if (action === 'configure') {
    const saved = await saveThumbnailEnhancerConfig(payload, tenantId, {
      ...(typeof input.overlayUrl === 'string' ? { overlayUrl: input.overlayUrl } : {}),
      ...(typeof input.titleFilterRegex === 'string' ? { titleFilterRegex: input.titleFilterRegex } : {}),
      ...(typeof input.showTitleBanner === 'boolean' ? { showTitleBanner: input.showTitleBanner } : {}),
    })
    return `Saved YouTube Thumbnail Enhancer config: overlay=${saved.overlayUrl || '(unset)'}, filter=\`${saved.titleFilterRegex}\`, titleBanner=${saved.showTitleBanner}.`
  }

  if (action === 'preview' || action === 'apply_one') {
    const videoId = extractYouTubeVideoId(String(input.videoId || ''))
    if (!videoId) return 'Provide a valid 11-character YouTube `videoId` or URL.'
    const res = await enhanceSingleVideoThumbnail(payload, {
      tenantId,
      videoId,
      titleOverride: typeof input.titleOverride === 'string' ? input.titleOverride : undefined,
      dateBadgeOverride: typeof input.dateBadgeOverride === 'string' ? input.dateBadgeOverride : undefined,
      dryRun: action === 'preview' || Boolean(input.dryRun),
      force: Boolean(input.force),
    })
    if (!res.ok) return `Thumbnail ${action} failed for \`${videoId}\`: ${res.reason || 'unknown error'}`
    if (res.skipped) return `Skipped \`${videoId}\` (${res.reason}). Pass \`force: true\` to re-apply.`
    return `${res.dryRun ? 'Dry-run preview' : 'Updated YouTube thumbnail'} for \`${videoId}\` (${Math.round((res.bytes || 0) / 1024)} KB) — Badge: **${res.dateBadge}** · Headline: **${res.headline}**${res.youtubeThumbnailUrl ? ` · Live URL: ${res.youtubeThumbnailUrl}` : ''}.`
  }

  if (action === 'run_batch') {
    const summary = await runDashcamThumbnailBatch(payload, {
      tenantId,
      limit: typeof input.limit === 'number' ? input.limit : 10,
      dryRun: Boolean(input.dryRun),
      force: Boolean(input.force),
    })
    const sampleLines = summary.results
      .slice(0, 8)
      .map((r) => `- \`${r.videoId}\`: ${r.ok ? 'OK' : `FAIL (${r.reason})`} — **${r.dateBadge}** · ${r.headline}`)
    return [
      `Dashcam Thumbnail Batch (${summary.dryRun ? 'DRY RUN' : 'LIVE'}):`,
      `- Matched: **${summary.matchedTotal}** · Already enhanced: **${summary.alreadyEnhanced}** · Remaining before run: **${summary.remainingBeforeRun}**`,
      `- Attempted: **${summary.attempted}** · Succeeded: **${summary.succeeded}** · Failed: **${summary.failed}**`,
      `- Daily YouTube quota used: **${summary.dailyCountUsed}/${summary.dailyCap}**`,
      ...(sampleLines.length ? ['', ...sampleLines] : []),
    ].join('\n')
  }

  if (action === 'localize_one') {
    const videoId = extractYouTubeVideoId(String(input.videoId || ''))
    if (!videoId) return 'Provide a valid 11-character YouTube `videoId` or URL.'
    const { localizeSingleYouTubeVideo } = await import('@/lib/youtube/youtubeLocalizations')
    const res = await localizeSingleYouTubeVideo(payload, {
      tenantId,
      videoId,
      requireAutoDub: false,
      syncDescription: true,
      dryRun: Boolean(input.dryRun),
      force: Boolean(input.force),
    })
    if (!res.ok) return `Localization failed for \`${videoId}\`: ${res.reason || 'unknown error'}`
    if (res.skipped) return `Skipped \`${videoId}\` (${res.reason}).`
    return `${res.dryRun ? 'Dry-run localized' : 'Published localized metadata to YouTube'} for \`${videoId}\` in **${res.languagesTranslated.length} languages** (${res.languagesTranslated.slice(0, 10).join(', ')}…).`
  }

  if (action === 'localize_batch') {
    const { runAutoDubLocalizationBatch } = await import('@/lib/youtube/youtubeLocalizations')
    const summary = await runAutoDubLocalizationBatch(payload, {
      tenantId,
      limit: typeof input.limit === 'number' ? input.limit : 5,
      requireAutoDub: true,
      syncDescription: true,
      dryRun: Boolean(input.dryRun),
      force: Boolean(input.force),
    })
    const lines = summary.results
      .slice(0, 8)
      .map((r) => `- \`${r.videoId}\`: ${r.skipped ? `SKIP (${r.reason})` : r.ok ? `OK (${r.languagesCount} langs)` : `FAIL (${r.reason})`}`)
    return [
      `YouTube 20-Language Auto-Dub Localization Batch (${summary.dryRun ? 'DRY RUN' : 'LIVE'}):`,
      `- Scanned: **${summary.scanned}** · Already localized: **${summary.alreadyLocalized}** · Succeeded: **${summary.succeeded}** · Skipped: **${summary.skipped}** · Failed: **${summary.failed}**`,
      `- Daily YouTube quota used: **${summary.dailyCountUsed}/${summary.dailyCap}**`,
      ...(lines.length ? ['', ...lines] : []),
    ].join('\n')
  }

  return `Unsupported manage_youtube_thumbnails action: "${action}".`
}

const MAX_BROADCAST_RECIPIENTS = 200
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function buildBroadcastHtml(opts: {
  tenantName: string
  subject: string
  body: string
  recipientName?: string
}): string {
  const greeting = opts.recipientName ? `<p style="margin:0 0 16px;">Hi ${escapeHtml(opts.recipientName)},</p>` : ''
  const paragraphs = opts.body
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 14px;line-height:1.6;">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('')
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a1a1a;background:#ffffff;">
  <div style="border-bottom:2px solid #0ea5e9;padding-bottom:12px;margin-bottom:20px;">
    <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#64748b;">${escapeHtml(opts.tenantName)}</div>
    <h1 style="font-size:20px;margin:6px 0 0;color:#0f172a;">${escapeHtml(opts.subject)}</h1>
  </div>
  ${greeting}
  <div>${paragraphs}</div>
  <hr style="border:none;border-top:1px solid #e2e8f0;margin:28px 0 16px;">
  <p style="font-size:12px;color:#64748b;margin:0;">Sent via ${escapeHtml(opts.tenantName)} · Angel OS</p>
</body>
</html>`
}

async function handleBroadcastToMembers(
  payload: Payload,
  input: Record<string, unknown>,
  ctx: { tenantId?: number | string; userId?: number | string },
): Promise<string> {
  const tenantId = ctx.tenantId
  if (tenantId == null) return 'No portal context available for member broadcast.'
  const tenantVal = typeof tenantId === 'string' && /^\d+$/.test(tenantId) ? Number(tenantId) : tenantId

  const action = String(input.action || 'preview').toLowerCase()
  const audience = String(input.audience || 'all_members').toLowerCase()
  const subject = String(input.subject || '').trim()
  const body = String(input.body || '').trim()
  const spaceRef = String(input.spaceId || '').trim()
  const alsoPostToSpace = Boolean(input.alsoPostToSpace)
  const replyTo = typeof input.replyTo === 'string' && input.replyTo.trim() ? input.replyTo.trim() : undefined

  if (!subject) return '`subject` is required for broadcast_to_members.'
  if (!body) return '`body` is required for broadcast_to_members.'
  if (action !== 'preview' && action !== 'send') {
    return '`action` must be "preview" or "send".'
  }
  if (action === 'send' && input.confirmed !== true) {
    return 'Refused to send without `confirmed: true`. Call `action="preview"` first, show the recipient count and draft to the user, and only send after explicit confirmation.'
  }

  // Resolve portal name for branded email header
  let tenantName = 'Angel OS'
  try {
    const tenant = (await payload.findByID({
      collection: 'tenants',
      id: tenantVal,
      depth: 0,
      overrideAccess: true,
    })) as { name?: string } | null
    if (tenant?.name) tenantName = tenant.name
  } catch {
    // default
  }

  // Resolve optional target Space
  let resolvedSpace: { id: number | string; name?: string } | null = null
  if (spaceRef || audience === 'space_members') {
    const spacesRes = await payload.find({
      collection: 'spaces',
      where: { tenant: { equals: tenantVal } },
      limit: 50,
      depth: 0,
      overrideAccess: true,
    })
    const spaces = (spacesRes.docs || []) as Array<{ id: number | string; name?: string; slug?: string }>
    if (spaceRef) {
      resolvedSpace =
        spaces.find(
          (s) =>
            String(s.id) === spaceRef ||
            (s.slug && s.slug.toLowerCase() === spaceRef.toLowerCase()) ||
            (s.name && s.name.toLowerCase() === spaceRef.toLowerCase()),
        ) || null
      if (!resolvedSpace) {
        return `Space "${spaceRef}" not found in this portal. Available spaces: ${spaces.map((s) => `${s.name || s.slug} (#${s.id})`).join(', ') || '(none)'}.`
      }
    } else if (spaces.length > 0) {
      resolvedSpace = spaces[0]!
    }
  }

  // Gather deduplicated human recipients
  const recipientMap = new Map<string, { email: string; name?: string }>()
  const addRecipient = (rawEmail: unknown, rawName?: unknown, isSystem?: unknown) => {
    if (isSystem === true) return
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : ''
    if (!email || !EMAIL_RE.test(email)) return
    if (email.startsWith('leo@') || email.endsWith('.local') || email.endsWith('@system.angelos')) return
    if (!recipientMap.has(email)) {
      const name = typeof rawName === 'string' && rawName.trim() ? rawName.trim() : undefined
      recipientMap.set(email, { email, name })
    }
  }

  let audienceLabel = 'All active portal members'

  if (audience === 'space_members') {
    if (!resolvedSpace) return 'No Space found in this portal to broadcast to.'
    audienceLabel = `Members of Space "${resolvedSpace.name || `#${resolvedSpace.id}`}"`
    const memberships = await payload.find({
      collection: 'space-memberships',
      where: {
        and: [{ space: { equals: resolvedSpace.id } }, { status: { equals: 'active' } }],
      },
      limit: MAX_BROADCAST_RECIPIENTS,
      depth: 1,
      overrideAccess: true,
    })
    for (const m of (memberships.docs || []) as Array<{ user?: { email?: string; name?: string; isSystemUser?: boolean } | number | string }>) {
      if (m.user && typeof m.user === 'object') {
        addRecipient(m.user.email, m.user.name, m.user.isSystemUser)
      }
    }
  } else if (audience === 'contacts') {
    audienceLabel = 'Portal CRM Contacts'
    const contacts = await payload.find({
      collection: 'contacts' as never,
      where: {
        and: [{ tenant: { equals: tenantVal } }, { status: { not_equals: 'unsubscribed' } }],
      } as never,
      limit: MAX_BROADCAST_RECIPIENTS,
      depth: 0,
      overrideAccess: true,
    })
    for (const c of (contacts.docs || []) as Array<{ email?: string; name?: string; firstName?: string }>) {
      addRecipient(c.email, c.name || c.firstName)
    }
  } else {
    // all_members (default)
    const memberships = await payload.find({
      collection: 'tenant-memberships',
      where: {
        and: [{ tenant: { equals: tenantVal } }, { status: { equals: 'active' } }],
      },
      limit: MAX_BROADCAST_RECIPIENTS,
      depth: 1,
      overrideAccess: true,
    })
    for (const m of (memberships.docs || []) as Array<{ user?: { email?: string; name?: string; isSystemUser?: boolean } | number | string }>) {
      if (m.user && typeof m.user === 'object') {
        addRecipient(m.user.email, m.user.name, m.user.isSystemUser)
      }
    }
  }

  const recipients = Array.from(recipientMap.values()).slice(0, MAX_BROADCAST_RECIPIENTS)

  if (recipients.length === 0) {
    return `No active email recipients found for audience **${audienceLabel}**.`
  }

  if (action === 'preview') {
    const sample = recipients
      .slice(0, 8)
      .map((r) => (r.name ? `${r.name} <${r.email}>` : r.email))
      .join(', ')
    const extra = recipients.length > 8 ? ` (+${recipients.length - 8} more)` : ''
    return [
      `## Broadcast Draft Preview (NOT YET SENT)`,
      `- **Portal**: ${tenantName}`,
      `- **Audience**: ${audienceLabel} (**${recipients.length}** recipient${recipients.length === 1 ? '' : 's'})`,
      `- **Recipients**: ${sample}${extra}`,
      `- **Also post to Space #announcements**: ${alsoPostToSpace ? 'Yes' : 'No'}`,
      `- **Subject**: ${subject}`,
      '',
      '### Body Preview',
      body.slice(0, 800) + (body.length > 800 ? '…' : ''),
      '',
      'Ask the user to confirm before calling `broadcast_to_members` with `action="send"` and `confirmed=true`.',
    ].join('\n')
  }

  // action === 'send' && confirmed === true
  const sender = await resolveEmailSender(payload, tenantVal)
  let sent = 0
  let failed = 0
  const errors: string[] = []

  for (const r of recipients) {
    try {
      const html = buildBroadcastHtml({
        tenantName,
        subject,
        body,
        recipientName: r.name,
      })
      await sender.sendEmail({
        to: r.email,
        subject,
        html,
        text: r.name ? `Hi ${r.name},\n\n${body}\n\n— ${tenantName}` : `${body}\n\n— ${tenantName}`,
        ...(replyTo ? { replyTo } : {}),
      })
      sent++
    } catch (err) {
      failed++
      if (errors.length < 3) {
        errors.push(`${r.email}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  let spacePosted = false
  if (alsoPostToSpace) {
    try {
      let targetSpaceId = resolvedSpace?.id
      if (!targetSpaceId) {
        const sRes = await payload.find({
          collection: 'spaces',
          where: { tenant: { equals: tenantVal } },
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })
        targetSpaceId = (sRes.docs?.[0] as { id?: number | string } | undefined)?.id
      }
      if (targetSpaceId) {
        await payload.create({
          collection: 'messages',
          data: {
            content: `**${subject}**\n\n${body}`,
            space: targetSpaceId,
            channel: 'announcements',
            messageType: 'announcement',
            priority: 'high',
            author: ctx.userId || 1,
            tenant: tenantVal,
            visibility: 'tenant',
          } as never,
          overrideAccess: true,
        })
        spacePosted = true
      }
    } catch {
      // Non-fatal if space has no announcements channel
    }
  }

  // Audit log entry
  try {
    await payload.create({
      collection: 'application-logs' as never,
      data: {
        level: failed > 0 && sent === 0 ? 'error' : 'info',
        source: 'leo-broadcast',
        message: `Broadcast "${subject}" to ${audienceLabel}: ${sent}/${recipients.length} sent (${failed} failed) via ${sender.provider}`,
        tenantId: String(tenantVal),
        resolved: true,
      } as never,
      overrideAccess: true,
    })
  } catch {
    // Non-fatal
  }

  const lines = [
    `## Broadcast Delivered`,
    `- **Subject**: ${subject}`,
    `- **Audience**: ${audienceLabel}`,
    `- **Email Delivery**: **${sent}/${recipients.length}** sent via ${sender.provider}${failed > 0 ? ` (${failed} failed)` : ''}`,
    ...(spacePosted ? [`- **Space Mirror**: Posted to \`#announcements\``] : []),
    ...(errors.length ? [`- **Sample Errors**: ${errors.join('; ')}`] : []),
  ]
  return lines.join('\n')
}

async function handleTraceClipOrigin(
  payload: Payload,
  input: Record<string, unknown>,
  ctx: { tenantId?: number | string },
): Promise<string> {
  const tenantId = Number(ctx.tenantId ?? 1)
  const postId = typeof input.postId === 'number' ? input.postId : null
  const slug = typeof input.slug === 'string' && input.slug.trim() ? input.slug.trim() : null
  const singleIdx =
    typeof input.clipIndex === 'number' && Number.isFinite(input.clipIndex)
      ? Math.floor(input.clipIndex)
      : null

  const { tracePostClipOrigins } = await import('@/lib/youtube/videoHarvester')
  const res = await tracePostClipOrigins(payload, {
    tenantId,
    ...(postId != null ? { postId } : {}),
    ...(slug ? { slug } : {}),
    ...(singleIdx != null ? { clipIndex: singleIdx } : {}),
  })

  if (!res.ok) {
    return `Could not trace clip origins: ${res.error || 'Post or clips not found.'}`
  }

  const lines = [
    `## Provenance & LCD Trace Complete — **${res.postTitle}** (\`/posts/${res.postSlug}\`)`,
    `Traced **${res.tracedCount}** sub-clip(s)${res.lcdMatches > 0 ? ` · **${res.lcdMatches}** cross-video LCD recurrence(s) detected` : ''}:`,
    ...res.clips.map((c, idx) => {
      const origin = c.originalPoster || c.creatorHandle || 'Unattributed'
      const plat = c.platform ? `[${c.platform.toUpperCase()}]` : ''
      const lcd = c.lcdCount && c.lcdCount > 1 ? ` · **LCD (${c.lcdCount} videos)**` : ''
      const date = c.firstSeenDate ? ` · First seen: ${c.firstSeenDate}` : ''
      const urlPart = c.originalUrl ? ` · [Earliest match](${c.originalUrl})` : ''
      const note = c.provenanceNote ? ` — ${c.provenanceNote}` : ''
      return `${idx + 1}. \`${c.timestamp}\` **${c.title}** ${plat} → **${origin}**${date}${lcd}${urlPart}${note}`
    }),
  ]
  return lines.join('\n')
}
