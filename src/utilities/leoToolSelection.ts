/**
 * leoToolSelection — which of LEO's ~120 tools to expose, and which are safe to
 * run concurrently.
 *
 * Two concerns, both conservative-by-design:
 *
 * 1. SUBSETTING. Sending every tool schema on every call costs prompt tokens and
 *    adds decision noise (more wrong tools to pick from). We hide clearly-admin /
 *    destructive / financial tools from *confirmed* non-admin users — who can't
 *    successfully call them anyway (server-side access control rejects them). The
 *    direction is safe: we only ever REMOVE admin tools from confirmed non-admins.
 *    Unknown roles → keep everything (never strip a tool we're unsure about).
 *
 * 2. PARALLELISM. Pure-read tools in one agentic round can run concurrently. This
 *    is an explicit allow-list (default = sequential): under-listing only forgoes
 *    a speedup; it never risks reordering a side-effecting call.
 */

/** Tools that mutate sensitive state or require elevated privilege. */
export const ADMIN_ONLY_TOOLS = new Set<string>([
  'guardian_review',
  // raw data escape hatches
  'payload_create', 'payload_update', 'payload_delete',
  // financial / billing
  'connect_stripe_account', 'disconnect_stripe_account', 'issue_refund', 'generate_invoice',
  'query_financial_reports',
  // platform / tenant config
  'configure_business', 'configure_endeavor', 'set_endeavor_image', 'set_work_attribution', 'update_theme_settings', 'update_navigation',
  'create_membership_plan', 'delete_membership_plan', 'apply_site_template',
  'configure_availability', 'configure_service', 'configure_payment_method',
  'research_and_provision', 'provision_tenant', 'clone_portal', 'onboard_vendor', 'manage_categories',
  // moderation / governance / incident
  'moderate_content', 'send_emergency_alert', 'document_incident', 'run_subsafe_check',
  'sign_constitution', 'request_endeavor_migration',
  // federation operator actions
  'broadcast_capability', 'broadcast_federation_message', 'route_federated_request',
  // observability & Oqtane ops
  'query_application_logs', 'connector_health_summary',
  'manage_scheduled_jobs', 'manage_revisions', 'manage_recycle_bin', 'manage_portal_ops', 'manage_youtube_thumbnails',
  'manage_video_harvester', 'trace_clip_origin', 'emit_client_directive', 'broadcast_to_members', 'compile_photoblog',
])

function isPrivileged(roles?: string[]): boolean {
  // Unknown roles → assume privileged so we never strip a tool someone might need.
  if (!roles || roles.length === 0) return true
  return (
    roles.includes('admin') ||
    roles.includes('super_admin') ||
    roles.includes('platform_admin') ||
    roles.includes('tenant_admin') ||
    roles.includes('tenant_manager')
  )
}

/** Filter the tool list for a user's roles. Privileged users get the full set. */
export function selectToolsForUser<T extends { name: string }>(tools: T[], roles?: string[]): T[] {
  if (!roles?.includes('super_admin')) tools = tools.filter(t => t.name !== 'guardian_review')
  if (isPrivileged(roles)) return tools
  return tools.filter((t) => !ADMIN_ONLY_TOOLS.has(t.name))
}

/** Pure-read tools — safe to execute concurrently within one agentic round. */
export const READ_ONLY_TOOLS = new Set<string>([
  'query_products', 'query_posts', 'search_geo_archive', 'query_site_content', 'query_bookings', 'query_spaces', 'query_projects',
  'query_events', 'query_event_registrations', 'query_availability', 'query_orders',
  'query_media', 'query_knowledge', 'query_inventory_history', 'query_federation',
  'query_peer_catalog', 'query_navigation', 'query_form_submissions', 'query_board_members',
  'view_cart', 'check_fees', 'check_available_slots', 'check_enterprise_health',
  'get_theme_settings', 'get_page_hero', 'get_enterprise_stage',
  'find_producers', 'find_synchronicities', 'browse_network', 'browse_federation_peers',
  'search_federation_wide', 'discover_federation_products',
  'fetch_reviews', 'suggest_products', 'recommend_products', 'analyze_trends',
  'extract_pdf_pages', 'federation_pulse', 'my_place', 'payload_find',
  'list_contacts', 'list_channel_media',
])

/** True only if every tool in the round is a pure read (→ safe to parallelize). */
export function allReadOnly(names: string[]): boolean {
  return names.length > 0 && names.every((n) => READ_ONLY_TOOLS.has(n))
}

/**
 * Lean core toolset for SMALL / FREE providers (Groq free tier, local 8GB).
 *
 * Why: LEO's full ~95-122 tool schemas are ~10k+ tokens. Groq's free tier caps
 * at 8000 tokens/minute, so a full-payload request 413s ("request too large for
 * model gpt-oss-20b … Limit 8000, Requested 12234"). These ~18 tools cover the
 * bulk of conversational turns (queries + content + booking + messaging) and
 * keep the request well under budget. Power tools (admin, financial, CRM,
 * federation ops) are dropped on the small tier — those turns escalate to the
 * gateway (full tools) on the deep-think rounds anyway.
 */
export const CORE_TOOL_NAMES = new Set<string>([
  // Content & Pages (8)
  'query_posts', 'create_post', 'update_post', 'query_site_content', 'create_page', 'update_page',
  'get_page_hero', 'set_page_hero',
  // Media & Visuals (5)
  'query_media', 'generate_image', 'improve_image', 'replace_image', 'analyze_image',
  // Monetize & Commerce (6)
  'query_products', 'create_product', 'update_product', 'query_orders', 'add_to_cart', 'view_cart',
  // Bookings & Appointments (5)
  'check_available_slots', 'create_booking', 'query_bookings', 'cancel_booking', 'reschedule_booking',
  // Audience & Memberships (4)
  'list_contacts', 'save_contact', 'list_membership_plans', 'invite_member',
  // Knowledge & Live RAG (2)
  'search_geo_archive', 'query_knowledge',
])

/**
 * Always-on operational tools for portal managers/admins on cloud models.
 * Already stripped for non-admins by `selectToolsForUser`, so including them
 * in `selectToolsForContext` guarantees LEO never forgets it can manage menus,
 * inspect stack-trace logs, or broadcast to members — without bloating the
 * <= 30 `CORE_TOOL_NAMES` budget for small/free models.
 */
export const ADMIN_CORE_TOOL_NAMES = new Set<string>([
  'guardian_review',
  'manage_portal_ops',
  'query_application_logs',
  'broadcast_to_members',
  'compile_photoblog',
  'add_gallery_to_page',
  'manage_revisions',
  'ingest_youtube_url',
  'trace_clip_origin',
])

/**
 * Subset tools by the resolved model. Small/free providers (groq/*, ollama/*)
 * get only CORE_TOOL_NAMES so the request fits their tight token budget; every
 * other provider (the cloud gateway) gets the full list it was given.
 */
export function selectToolsForModel<T extends { name: string }>(tools: T[], modelId: string): T[] {
  const isSmallProvider = modelId.startsWith('groq/') || modelId.startsWith('ollama/')
  if (!isSmallProvider) return tools
  return tools.filter((t) => CORE_TOOL_NAMES.has(t.name))
}

// ── Context subsetting — the big cloud-provider win ──────────────────────────
// Cloud providers (Gemini via the OpenAI-compat shim) get NO prompt caching here,
// so the full ~159-tool schema (~30-34k tokens) is re-sent and re-billed every
// turn AND every agentic round. That's the latency. Instead: always send the CORE
// conversational set, plus the tools most RELEVANT to this message (keyword-scored
// over each tool's name + description), capped. A commerce chat no longer ships the
// 20 federation/provisioning schemas. Direction is safe-ish: CORE always survives,
// and the cap is generous — but a keyword-miss can drop a tool, so keep the cap
// comfortable and the kill-switch (LEO_TOOL_SUBSET=off) handy.

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'of', 'for', 'in', 'on', 'my', 'me', 'you', 'is', 'it',
  'this', 'that', 'with', 'can', 'please', 'how', 'what', 'get', 'set', 'do', 'does', 'i', 'we',
  'our', 'your', 'has', 'have', 'was', 'are', 'be', 'as', 'at', 'by', 'from', 'all', 'any',
])

function tokenize(s: string): string[] {
  return (s.toLowerCase().match(/[a-z0-9]+/g) || []).filter((w) => w.length > 2 && !STOPWORDS.has(w))
}

/**
 * Pick CORE + the tools most relevant to `userMessage` (up to `cap` total).
 * `tools` should already be role-filtered (selectToolsForUser). Empty/short
 * messages → CORE only (covers conversational turns).
 */
export function selectToolsForContext<T extends { name: string; description?: string }>(
  tools: T[],
  userMessage: string,
  opts: { cap?: number } = {},
): T[] {
  const cap = opts.cap ?? 40
  // Preserve messaging and personal context on cloud calls without expanding small provider payloads.
  const core = tools.filter((t) => CORE_TOOL_NAMES.has(t.name) || ADMIN_CORE_TOOL_NAMES.has(t.name) ||
    t.name === 'send_message' || t.name === 'my_place')
  const msgTokens = tokenize(userMessage)
  if (msgTokens.length === 0 || tools.length <= cap) {
    // No signal, or already small enough — don't bother scoring.
    return tools.length <= cap ? tools : core
  }
  const msgSet = new Set(msgTokens)
  const coreNames = new Set(core.map((t) => t.name))
  const scored = tools
    .filter((t) => !coreNames.has(t.name))
    .map((t) => {
      const nameTokens = new Set(tokenize(t.name))
      const descTokens = new Set(tokenize(t.description || ''))
      let score = 0
      for (const w of msgSet) {
        if (nameTokens.has(w)) score += 3 // a name hit is a strong signal
        else if (descTokens.has(w)) score += 1
      }
      return { t, score }
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
  const room = Math.max(0, cap - core.length)
  return [...core, ...scored.slice(0, room).map((s) => s.t)]
}
