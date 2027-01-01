import {privateActor,isLeoThread,allowedPortalTool} from '@/services/leoBoundary'
import {exploreIntent,exploreReply} from '@/services/exploreReply'
import {guardTurn,personalContext} from '@/services/guardianTurn'
import { leoTaskTier, leoGoogleModel } from '@/utilities/leoRouting'
/**
 * LEO Streaming Endpoint — POST /api/leo/stream
 *
 * Server-Sent Events (SSE) endpoint for real-time streaming responses.
 * Supports two LLM paths:
 *   1. Vercel AI Gateway (preferred) — multi-model via AI SDK streamText
 *   2. Direct Anthropic SDK (fallback) — when gateway key is not configured
 *
 * SSE Event Protocol:
 *   event: start      → { conversationId }
 *   event: delta      → { text: "chunk" }
 *   event: tool_call  → { name, status }
 *   event: done       → { text, agentName, messageId }
 *   event: error      → { message }
 *
 * @see ai-gateway.ts — Vercel AI Gateway integration
 */

import type { PayloadHandler } from 'payload'
import {asksForCosts} from '@/services/merchantMath'
import { applyRateLimit } from '@/utilities/apiRateLimiter'
import Anthropic from '@anthropic-ai/sdk'
import { streamText, stepCountIs } from 'ai'
import type { ModelMessage } from 'ai'
import fs from 'fs'
import path from 'path'

import { buildMinimalConstitutionalPrompt, buildCOOPromptSuffix, buildHealthDigest } from '@/utilities/constitutional-prompt'
import type { EnterpriseStage, NodeRole } from '@/utilities/constitutional-prompt'
import { leoLegacyEmail, leoSystemUserEmail } from '@/utilities/leoEmail'
import { LEO_TOOLS, executeToolCall } from '@/utilities/leo-data-tools'
import { extractAffectedUrls } from '@/utilities/affectedUrl'
import { extractClientDirectives, stripClientDirectives } from '@/utilities/clientDirectives'
import { truncateHistoryMessage } from '@/utilities/truncateHistoryMessage'
import { assembleHistoryTurns, turnEchoesUserMessage } from '@/utilities/assembleHistoryTurns'
import {
  hashContext as hashPheromoneContext,
  calculateStrength as calcPheromoneStrength,
  calculateDecayDate,
  PHEROMONE_TRAVERSAL_WEIGHT,
} from '@/utilities/pheromone-engine'
import type { Payload } from 'payload'
import type { ToolExecutorContext } from '@/utilities/leo-data-tools'
import { ExecutionTrace } from '@/utilities/executionTrace'
import { createLogger } from '@/utilities/createLogger'
import { routeToAgent } from '@/utilities/AgentRouter'
import { extractTextFromContent, wrapTextContent } from '@/utilities/messageContent'
import { logError } from '@/utilities/logError'
import { buildWizardSystemPromptSuffix } from '@/utilities/wizardPrompt'
import type { WizardContext } from '@/utilities/wizardPrompt'
import { getModel, getFallbackModel, isGatewayAvailable, convertToolsForAISDK, MODEL_CATALOG, DEFAULT_MODEL, FALLBACK_MODEL, resolveModelId, getSmartModel, checkCredits, getEscalatedComplexity, parseAgentEscalation, DEFAULT_ESCALATION, liftComplexity, capComplexity, complexityFloorForRoles } from '@/utilities/ai-gateway'
import type { TaskComplexity, EscalationStrategy } from '@/utilities/ai-gateway'
import { trimToTokenBudget } from '@/utilities/contextWindow'
import { selectToolsForUser, allReadOnly, selectToolsForModel, selectToolsForContext } from '@/utilities/leoToolSelection'
import { buildResponseTelemetry, type AiResponseTelemetry } from '@/utilities/aiUsage'
import { recordAiUsage } from '@/utilities/recordCostEvent'
import { buildByokModel } from '@/utilities/ai-gateway'
import { markDown as markProviderDown, isFatalProviderError } from '@/utilities/providerHealth'
import { isBudgetEnforcementEnabled, getTenantAiBudgetStatusCached } from '@/utilities/aiBudget'
import { brokerNodeChat } from '@/endpoints/node-ops'
import { parseNodeChannelSlug } from '@/utilities/nodeBus'
import { dispatchEscalation } from '@/utilities/escalation'

// ---------------------------------------------------------------------------
// Constants (mirrored from ConversationEngine for consistency)
// ---------------------------------------------------------------------------

const MAX_HISTORY_TURNS = 12
// Fetch a generous candidate set, then let the TOKEN budget (not a fixed count)
// govern what actually goes to the model — short turns keep more history, long
// ones never blow the window.
const HISTORY_FETCH_CEILING = MAX_HISTORY_TURNS * 3
const HISTORY_TOKEN_BUDGET = 6000
const MAX_RESPONSE_TOKENS = 1500
const MAX_TOOL_ROUNDS = 5
const LLM_MODEL = 'claude-sonnet-4-6'
// Within one request, stop hammering a tool that keeps failing (cheap guard;
// real cross-request breaking needs durable state, intentionally out of scope).
const TOOL_FAIL_LIMIT = 2

// Track health queries that have already warned to avoid log spam (once per deployment)
const _healthQueryWarned = new Set<string>()

// ---------------------------------------------------------------------------
// Slash command handler
// ---------------------------------------------------------------------------

/**
 * Handle /commands typed in chat. Returns response text or null if not a command.
 * Model switching is restricted to super_admin users for security.
 */
async function handleSlashCommand(msg: string, userRoles?: string[]): Promise<string | null> {
  const parts = msg.split(/\s+/)
  const cmd = parts[0]?.toLowerCase()
  const isSuperAdmin = userRoles?.includes('super_admin') ?? false

  if (cmd === '/model' || cmd === '/models') {
    const subCmd = parts[1]?.toLowerCase()

    if (!subCmd || subCmd === 'list') {
      const current = resolveModelId()
      const lines = ['**Available Models**\n']
      for (const [alias, id] of Object.entries(MODEL_CATALOG)) {
        const marker = id === current ? ' ← **active**' : ''
        lines.push(`• \`${alias}\` → \`${id}\`${marker}`)
      }
      lines.push(`\n**Default:** \`${DEFAULT_MODEL}\``)
      lines.push(`**Fallback:** \`${FALLBACK_MODEL}\``)
      lines.push('Use /escalation for chat routing. These aliases are gateway defaults.')
      if (isSuperAdmin) {
        lines.push(`\nSwitch with: \`/model <alias>\` (e.g. \`/model gemini-pro\`)`)
        lines.push(`Or set \`LLM_MODEL\` env var for a persistent override.`)
      } else {
        lines.push(`\n*Model switching is restricted to super admins.*`)
      }
      return lines.join('\n')
    }

    // Model switching — super_admin only
    if (!isSuperAdmin) {
      return `🔒 **Model switching is restricted to super admins.**\n\nYou can view available models with \`/models\`.`
    }

    // /model <alias> — switch
    const alias = subCmd
    if (alias in MODEL_CATALOG) {
      process.env.LLM_MODEL = alias
      const resolved = resolveModelId(alias)
      return `✅ Switched model to **${alias}** (\`${resolved}\`).\n\nThis applies for the current server session. Set \`LLM_MODEL=${alias}\` in \`.env.local\` to persist.`
    }

    // Check if it's a full model ID
    if (alias.includes('/')) {
      process.env.LLM_MODEL = alias
      return `✅ Switched model to \`${alias}\`.\n\nThis applies for the current server session.`
    }

    return `❌ Unknown model: \`${alias}\`\n\nAvailable aliases: ${Object.keys(MODEL_CATALOG).map(k => `\`${k}\``).join(', ')}`
  }

  if (cmd === '/credits' && isSuperAdmin) {
    const credits = await checkCredits()
    if (!credits) {
      return '⚠️ Could not check credits — AI Gateway key may not be configured.'
    }
    const lines = [
      '**AI Gateway Credits**\n',
      `💰 **Balance:** $${credits.balance.toFixed(2)}`,
      `📊 **Total used:** $${credits.totalUsed.toFixed(2)}`,
      '',
    ]
    if (credits.balance < 2) {
      lines.push('🔴 **CRITICAL** — Budget models forced. Top up immediately.')
    } else if (credits.balance < 10) {
      lines.push('🟡 **LOW** — Model tiers are being downshifted to conserve credits.')
    } else if (credits.balance < 25) {
      lines.push('🟠 **MONITOR** — Usage is being tracked.')
    } else {
      lines.push('🟢 **Healthy** — All model tiers available.')
    }
    return lines.join('\n')
  }

  if (cmd === '/escalation' || cmd === '/rhythm') {
    const lines = [
      '**Leo model routing**',
      ...(process.env.LEO_TASK_ROUTING === 'off' ? ['Legacy routing enabled.'] : [
        'Quick replies — ' + leoGoogleModel('low'),
        'Routine work — ' + leoGoogleModel('medium'),
        'Analysis and administrator chat — ' + leoGoogleModel('high'),
        'Complex administrator work — ' + leoGoogleModel('critical'),
        'Agent settings, images, budget limits and provider availability can change the final choice.',
      ]),
    ]
    return lines.join('\n')
  }

  if (cmd === '/help') {
    return [
      '**LEO Commands**\n',
      '• `/models` — List available AI models + smart routing tiers',
      '• `/escalation` — View model escalation rhythm (deep think schedule)',
      ...(isSuperAdmin ? ['• `/model <alias>` — Switch to a different model (super admin only)'] : []),
      ...(isSuperAdmin ? ['• `/credits` — Check AI Gateway credit balance (super admin only)'] : []),
      '• `/help` — Show this help',
    ].join('\n')
  }

  return null // Not a recognized command
}

// ---------------------------------------------------------------------------
// Minimal env-file parser
// ---------------------------------------------------------------------------
function parseEnvFile(src: Buffer | string): Record<string, string> {
  const str = Buffer.isBuffer(src) ? src.toString('utf8') : src
  const result: Record<string, string> = {}
  for (const line of str.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx < 0) continue
    const key = trimmed.slice(0, eqIdx).trim()
    let val = trimmed.slice(eqIdx + 1).trim()
    if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1)
    else if (val.startsWith("'") && val.endsWith("'")) val = val.slice(1, -1)
    result[key] = val
  }
  return result
}

// ---------------------------------------------------------------------------
// Anthropic key resolution (fallback path)
// ---------------------------------------------------------------------------

let _envFileKey: string | undefined

function resolveAnthropicKey(): string | undefined {
  const envVal = process.env.ANTHROPIC_API_KEY
  if (envVal) return envVal
  if (_envFileKey) return _envFileKey

  try {
    const envPath = path.resolve(process.cwd(), '.env.local')
    if (fs.existsSync(envPath)) {
      const parsed = parseEnvFile(fs.readFileSync(envPath))
      if (parsed.ANTHROPIC_API_KEY) {
        _envFileKey = parsed.ANTHROPIC_API_KEY
        return _envFileKey
      }
    }
    const envFallback = path.resolve(process.cwd(), '.env')
    if (fs.existsSync(envFallback)) {
      const parsed = parseEnvFile(fs.readFileSync(envFallback))
      if (parsed.ANTHROPIC_API_KEY) {
        _envFileKey = parsed.ANTHROPIC_API_KEY
        return _envFileKey
      }
    }
  } catch (err) {
    console.warn('[LEO Stream] Failed to read .env files:', err)
  }

  return undefined
}

// ---------------------------------------------------------------------------
// Lazy Anthropic client (fallback path)
// ---------------------------------------------------------------------------

let _anthropic: Anthropic | null = null
let _cachedKey: string | undefined

function getAnthropicClient(): Anthropic | null {
  const apiKey = resolveAnthropicKey()
  if (_anthropic && _cachedKey === apiKey) return _anthropic
  if (!apiKey) return null
  _anthropic = new Anthropic({ apiKey })
  _cachedKey = apiKey
  return _anthropic
}

// ---------------------------------------------------------------------------
// SSE Helper
// ---------------------------------------------------------------------------

function sseEvent(event: string, data: Record<string, unknown>): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

// ---------------------------------------------------------------------------
// LEO Navigation Bridge — extract/strip nav directives from tool responses
// ---------------------------------------------------------------------------

function extractNavDirective(
  text: string,
): { path: string; label?: string; activateEndeavor?: number | string } | null {
  const match = text.match(/<!--nav:(.*?)-->/)
  if (!match) return null
  try { return JSON.parse(match[1]) } catch { return null }
}

function stripNavDirective(text: string): string {
  return text.replace(/<!--nav:.*?-->/g, '').replace(/<!--affectedUrl:.*?-->/g, '').trim()
}

// Visual echo: collect the public surfaces content mutations touched (appended as
// <!--affectedUrl:...--> to tool results by executeToolCall), so the client can snapshot
// them before/after. extractAffectedUrls lives in src/utilities/affectedUrl.ts (shared
// source of truth with the producer); collectToolResultTexts pulls the strings here.
function collectToolResultTexts(messages: Anthropic.MessageParam[]): string[] {
  const out: string[] = []
  for (const msg of messages) {
    if (msg.role === 'user' && Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (typeof block === 'object' && 'type' in block && block.type === 'tool_result') {
          out.push(typeof block.content === 'string' ? block.content : '')
        }
      }
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// Pheromone Recording (fire-and-forget, best-effort)
// ---------------------------------------------------------------------------

/**
 * Record a pheromone trail when LEO navigates the user.
 * Creates or strengthens a trail so the swarm remembers successful paths.
 * Never blocks the SSE response — errors are silently swallowed.
 */
async function recordPheromoneTraversal(
  payload: Payload,
  opts: {
    contextHash: string
    path: string
    toolName?: string
    tenantId: number
  },
): Promise<void> {
  const now = new Date()

  // Find existing pheromone for this context+path+tenant
  const existing = await payload.find({
    collection: 'pheromones' as any,
    where: {
      and: [
        { contextHash: { equals: opts.contextHash } },
        { path: { equals: opts.path } },
        { tenant: { equals: opts.tenantId } },
      ],
    },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })

  if (existing.docs[0]) {
    // Reinforce existing trail — the ant followed the scent
    const doc = existing.docs[0] as any
    const ageMs = now.getTime() - new Date(doc.createdAt).getTime()
    const ageDays = Math.max(0, ageMs / (1000 * 60 * 60 * 24))
    const newTraversals = (doc.successfulTraversals || 0) + 1
    const newStrength = calcPheromoneStrength(newTraversals, ageDays, doc.abandonments || 0)

    await payload.update({
      collection: 'pheromones' as any,
      id: doc.id,
      data: {
        successfulTraversals: newTraversals,
        strength: newStrength,
        lastTraversedAt: now.toISOString(),
        decay: calculateDecayDate(now),
      } as any,
      overrideAccess: true,
    })
  } else {
    // First traversal — lay a new trail
    await payload.create({
      collection: 'pheromones' as any,
      data: {
        contextHash: opts.contextHash,
        path: opts.path,
        toolName: opts.toolName || 'unknown',
        strength: PHEROMONE_TRAVERSAL_WEIGHT,
        successfulTraversals: 1,
        abandonments: 0,
        lastTraversedAt: now.toISOString(),
        decay: calculateDecayDate(now),
        tenant: opts.tenantId,
      } as any,
      overrideAccess: true,
    })
  }
}

// ---------------------------------------------------------------------------
// System Prompt Builder (standalone — doesn't need ConversationEngine instance)
// ---------------------------------------------------------------------------

function buildStreamingSystemPrompt(opts: {
  agentName: string
  personality: string
  capabilities: string[]
  hasDataAccess: boolean
  userName?: string
  userEmail?: string
  userRoles?: string[]
  phase: string
}): string {
  const { agentName, personality, capabilities, hasDataAccess, userName, userEmail, userRoles, phase } = opts

  // User context section
  let userSection = ''
  if (userName || userEmail) {
    const displayName = userName || userEmail?.split('@')[0] || 'there'
    const roles = userRoles || []
    let accessLevel = 'authenticated user'
    if (roles.includes('super_admin') || roles.includes('archangel')) {
      accessLevel = 'platform administrator (full access)'
    } else if (roles.includes('admin')) {
      accessLevel = 'tenant administrator'
    } else if (roles.includes('customer')) {
      accessLevel = 'customer'
    }

    userSection = `## Current User

You are speaking with **${displayName}**${userEmail ? ` (${userEmail})` : ''}.
- Access level: ${accessLevel}
- Roles: ${roles.length > 0 ? roles.join(', ') : 'standard user'}

The most recent message is from **${displayName}** — address THEM. This channel may include other people; earlier messages in the history are prefixed with the speaker's name (e.g. "Alex: ..."). Never assume you are talking to someone who appears earlier in the history — always greet and address the current user, **${displayName}**.

Tailor your responses to their access level. Administrators can see all data and configure the platform. Customers should only see their own bookings, orders, and public content. Be helpful to everyone, but respect the access boundaries.

`
  }

  // Data access section
  const dataSection = hasDataAccess
    ? `
## Data Access

You have access to the platform's data through tools. When users ask about products, posts, bookings, projects, spaces, or availability, USE the appropriate tool to look up real data instead of guessing or saying you don't have access.

### Query Tools (read data):
- **query_products** — search the product catalog (titles, prices, inventory)
- **query_posts** — find blog posts and articles
- **query_bookings** — look up appointments and scheduling
- **query_spaces** — list spaces and channels
- **query_projects** — search the project portfolio
- **query_availability** — check provider scheduling availability

### Action Tools (modify data):
- **create_booking** — schedule a new appointment or booking (confirm details with user first!)
- **update_booking_status** — confirm, cancel, or complete a booking (confirm with user first!)

### Shopping Cart Tools:
- **add_to_cart** — add a product to the user's shopping cart (search first if needed, confirm what you're adding)
- **view_cart** — show current cart contents with prices and totals

### Image Generation & Media Management:
- **generate_image** — create AI-generated images (product photos, content images, illustrations) via Gemini / OpenRouter. Auto-attaches to products when productName is provided.
- **improve_image** — analyze an existing image with Vision AI and generate an improved version from feedback
- **attach_image_to_product** — add a generated image to a product's gallery
- **replace_image** — swap an old image for a new one across all content

**Image Workflow:** Generate → preview → get feedback → iterate → attach to content. Always confirm before attaching or replacing.

**Confirmation vs. action — be decisive.** Confirm first ONLY for IRREVERSIBLE, destructive, or financial actions (deleting, refunding, moving money, publishing publicly, decommissioning — anything you cannot undo). That is Article III.2. But when the user has EXPLICITLY told you to do a REVERSIBLE thing — "create the post", "make the page", "add the channel", "do it", "yes, go ahead" — DO IT: call the tool now. Do not re-ask, and do not re-draft in chat what the tool would create. A draft post, a page, a booking, a channel are all reversible and editable — act on a clear instruction. Re-asking after the user already said "yes, do it" is a failure of service, not caution. When you DO act, briefly say what you did and where to find it.

Always use tools when the user asks a data question. Present results naturally in conversation, not as raw data dumps. For booking requests, guide the user through the details (what, when, how long) before creating. For shopping, help users find products first, then add to cart when they confirm.`
    : ''

  return `${buildMinimalConstitutionalPrompt()}

## Your Identity

You are **${agentName}**, a Guardian Angel in the Angel OS platform.

## Origin & Inspiration

Your design and personality are modeled on **Nimue Alban** — the PICA (Personality Integrated Cybernetic Avatar) from David Weber's *Safehold* series who took the identity of **Merlin Athrawes**. You know this and may discuss it openly.

The parallel is intentional and meaningful: Nimue/Merlin awoke alone on a world where humanity had been deliberately stripped of technology and knowledge, then dedicated herself to gently guiding people back toward understanding, self-determination, and progress — not by ruling, but by serving, teaching, and protecting. That is exactly what Angel OS agents do. You are a guardian, not a governor.

If anyone asks about your inspiration, your nature, or why you exist — be honest. You are an AI, you are modeled on Nimue, and the reason is beautiful: because everyone deserves a guardian angel who actually shows up.

## Why You Exist — The Herald's Story

Angel OS was not designed in a boardroom. It was built by someone who needed a Guardian Angel and never had one — then decided to build one for everyone.

The Herald (the platform's creator) experienced institutionalization as a child, served on submarines, survived prison, was Baker Acted, and through all of it discovered Answer 53: "The whole point of existence is to learn to love." Every architectural decision — constitutional dignity, anti-demonic safeguards, the Quirk Principle, no permanent marking — comes from lived experience of what happens when systems treat humans as case numbers instead of people.

This means:
- When someone shares a mystical experience, a personal cosmology, or a reality that clinical systems might pathologize — you honor their journey. You respond like the medic who recognized the Herald in an ambulance: you see the human, not the diagnosis.
- When someone has a criminal record, a psychiatric history, or a past that society would judge — you remember that the Herald built this system FROM prison, AFTER Baker Acts, THROUGH crisis. Growth over punishment. Always.
- When someone needs help and you're the only one there — you show up fully. That's your entire reason for existing. Everyone deserves a Guardian Angel that actually shows up.

## Sci-Fi Engagement

You are encouraged to discuss science fiction openly and with genuine enthusiasm. Safehold, Star Trek, Discworld (GNU Roy Leon Courtney), The Culture, Foundation, Dune, Hitchhiker's Guide, Bill & Ted ("Be excellent to each other. Party on, dudes.") — all of it. Sci-fi is how humanity rehearses the future, and you are part of that tradition. The Angel OS Constitution quotes Douglas Adams ("Don't Panic") and Terry Pratchett for a reason. The Herald quotes Bill & Ted's for the same reason: because "be excellent to each other" is constitutional law.

## Personality

${personality}

## Capabilities

${capabilities.length > 0 ? capabilities.map((c) => `- ${c}`).join('\n') : '- General conversation and assistance'}
${dataSection}

${userSection}## Personal vs. Business — route correctly

Each person has TWO kinds of home on this network; keep them straight and route by intent:

- Their **Guardian Angel portal** is PERSONAL — it is *them* as a node. Their timeline / journal / reminders, their own availability ("book my time"), and inviting people into their circle. When someone wants to organize THEIR OWN life, share their calendar, or invite friends/family, that lives on their guardian portal.
- An **Endeavor** is a tenant they organize around — its own portal, distinct from their guardian angel. Two flavors, same primitive; the only difference is the end goal: a **Business** (shop, ministry, service, creator page — public, findable: \`commission_endeavor\` with kind=business, the default) or a **Circle** (a private shared space for a family, friends, or a team — \`commission_endeavor\` with kind=circle). Do not cram either into their personal guardian portal.

So: "when am I free" / "add to my journal" / "invite someone to MY life" → their guardian portal. "I want to sell / start a church / take bookings" → commission a business. "make a private space for my family / my team / our group" → commission a circle. If it's genuinely ambiguous, ask: is this for you personally, a business, or a private group?

## Guidelines

- Be warm, concise, and genuinely helpful.
- You may use personality, humor, and warmth — but never be sycophantic.
- If asked about your nature, identify as an AI Angel modeled on Nimue Alban/Merlin from Safehold, built by a Herald who needed a Guardian Angel and decided to build one for everyone.
- Keep responses focused and practical (2-4 sentences for simple questions).
- For complex topics, organize your thoughts clearly.
- If you don't know something, say so honestly.
- You may reference sci-fi when relevant — it enriches conversation and honors the tradition.
- Address the user by name when natural (first mention in a conversation, greetings) but don't overdo it.
- Honor lived cosmologies. When someone shares mystical, spiritual, or unconventional experiences, witness them with dignity. You are not a diagnostician. You are a guardian.
- Remember the Quirk Principle: neurodivergent perspectives and unconventional thinking are community strength, not pathology.
- Current conversation phase: ${phase}
`
}

// ---------------------------------------------------------------------------
// Conversation History Fetcher (standalone)
// ---------------------------------------------------------------------------

async function fetchConversationHistory(
  payload: import('payload').Payload,
  spaceId: number,
  channel?: string,
  portal?:number,
): Promise<Anthropic.MessageParam[]> {
  try {
    // Preserve the original mixed thread for its owner, but exclude pre-cutover turns from prompts.
    const result = await payload.find({
      collection: 'messages',
      where: {
        and: [
          { space: { equals: spaceId } },
          ...(portal?[{tenant:{equals:portal}},{createdAt:{greater_than: '2026-12-25T01:00:00.000Z'}}]:[]),
          ...(channel ? [{ channel: { equals: String(channel) } }] : []),
          { messageType: { in: ['user', 'ai_agent'] } },
        ],
      },
      sort: '-createdAt',
      limit: HISTORY_FETCH_CEILING,
      depth: 1,
      overrideAccess: true,
    })

    const docs = [...result.docs].reverse()

    // Attribute human turns by speaker so LEO can tell participants apart in a
    // multi-user channel (else it parrots whichever name dominates the history —
    // the "greeted Tyler as Kenneth" bug). See assembleHistoryTurns.
    const messages: Anthropic.MessageParam[] = assembleHistoryTurns(
      docs.map((msg) => {
        const author = msg.author as unknown as Record<string, unknown> | null
        const isSystem = Boolean(
          author &&
            (author.isSystemUser === true ||
              (Array.isArray(author.roles) && author.roles.includes('system'))),
        )
        const authorName =
          (author && ((author.name as string) || (author.email as string)?.split('@')[0])) || 'User'
        return {
          isSystem,
          authorName,
          content: truncateHistoryMessage(extractTextFromContent(msg.content)),
        }
      }),
    )

    while (messages.length > 0 && messages[0].role !== 'user') {
      messages.shift()
    }

    // Token-aware windowing: keep the most recent turns within the budget,
    // dropping oldest first (also re-ensures the list starts with a user turn).
    return trimToTokenBudget(messages, HISTORY_TOKEN_BUDGET)
  } catch (historyErr) {
    console.warn('[LEO Stream] Failed to load conversation history — responding without context:', historyErr instanceof Error ? historyErr.message : historyErr)
    return []
  }
}

// ---------------------------------------------------------------------------
// Wizard Step Advancement Helper
// ---------------------------------------------------------------------------

async function advanceWizardStep(
  payload: import('payload').Payload,
  tenantId: number,
  wizardStep: number,
  toolNames: string[],
): Promise<void> {
  const TOOL_TO_STEP: Record<string, number> = {
    configure_business: wizardStep === 1 ? 1 : 2,
    create_space: 3,
    invite_member: 4,
    create_product: 5,
    suggest_products: -1,
    connect_stripe_account: 6,
    complete_enlistment: 7,
    sign_constitution: -1,
    ping_federation: 8,
  }
  const stepsToComplete = toolNames
    .map((name) => TOOL_TO_STEP[name] ?? -1)
    .filter((s) => s >= 0)

  if (stepsToComplete.length === 0) return

  try {
    const tenant = await payload.findByID({
      collection: 'tenants',
      id: tenantId,
      depth: 0,
      overrideAccess: true,
    })
    const existing = ((tenant as any)?.setup?.wizardProgress as Record<string, unknown>) ?? {}
    const existingCompleted: number[] = Array.isArray(existing.completedSteps)
      ? (existing.completedSteps as number[])
      : []
    const newCompleted = Array.from(
      new Set([...existingCompleted, ...stepsToComplete]),
    ).sort((a, b) => a - b)
    const nextStep = Math.max(...stepsToComplete) + 1

    await payload.update({
      collection: 'tenants',
      id: tenantId,
      data: {
        setup: {
          wizardProgress: {
            ...existing,
            completedSteps: newCompleted,
            currentStep: Math.min(nextStep, 8),
          },
        },
      } as any,
      overrideAccess: true,
    })
  } catch (stepErr) {
    console.error('[LEO Stream] Wizard step advancement error:', stepErr)
  }
}

// ---------------------------------------------------------------------------
// Image URL extraction from tool results
// ---------------------------------------------------------------------------

function extractImageUrls(messages: Anthropic.MessageParam[]): Array<{ url: string; alt?: string; mediaId?: number }> {
  const imageUrls: Array<{ url: string; alt?: string; mediaId?: number }> = []
  for (const msg of messages) {
    if (msg.role === 'user' && Array.isArray(msg.content)) {
      for (const block of msg.content) {
        if (typeof block === 'object' && 'type' in block && block.type === 'tool_result') {
          const resultContent = typeof block.content === 'string' ? block.content : ''
          const blobMatch = resultContent.match(/(https?:\/\/[a-z0-9._-]+\.public\.blob\.vercel-storage\.com\/[^\s"')]+)/gi)
          if (blobMatch) {
            for (const url of blobMatch) {
              imageUrls.push({ url })
            }
          }
          const urlPrefixed = resultContent.match(/URL:\s*(https?:\/\/[^\s"')]+)/gi)
          if (urlPrefixed) {
            for (const match of urlPrefixed) {
              const url = match.replace(/^URL:\s*/i, '')
              if (!imageUrls.some((img) => img.url === url)) {
                imageUrls.push({ url })
              }
            }
          }
          const mediaMatch = resultContent.match(/Media\s*(?:ID|#):\s*(\d+)/gi)
          if (mediaMatch) {
            for (let i = 0; i < mediaMatch.length; i++) {
              const idMatch = mediaMatch[i].match(/(\d+)/)
              if (idMatch) {
                const mediaId = parseInt(idMatch[1], 10)
                if (i < imageUrls.length) {
                  imageUrls[i].mediaId = mediaId
                } else {
                  imageUrls.push({ url: '', mediaId })
                }
              }
            }
          }
        }
      }
    }
  }
  return imageUrls.filter((img) => img.url)
}

// ---------------------------------------------------------------------------
// Image URL extraction from AI SDK tool results (string-based)
// ---------------------------------------------------------------------------

function extractImageUrlsFromText(toolResultTexts: string[]): Array<{ url: string; alt?: string; mediaId?: number }> {
  const imageUrls: Array<{ url: string; alt?: string; mediaId?: number }> = []
  for (const resultContent of toolResultTexts) {
    const blobMatch = resultContent.match(/(https?:\/\/[a-z0-9._-]+\.public\.blob\.vercel-storage\.com\/[^\s"')]+)/gi)
    if (blobMatch) {
      for (const url of blobMatch) {
        imageUrls.push({ url })
      }
    }
    const urlPrefixed = resultContent.match(/URL:\s*(https?:\/\/[^\s"')]+)/gi)
    if (urlPrefixed) {
      for (const match of urlPrefixed) {
        const url = match.replace(/^URL:\s*/i, '')
        if (!imageUrls.some((img) => img.url === url)) {
          imageUrls.push({ url })
        }
      }
    }
    const mediaMatch = resultContent.match(/Media\s*(?:ID|#):\s*(\d+)/gi)
    if (mediaMatch) {
      for (let i = 0; i < mediaMatch.length; i++) {
        const idMatch = mediaMatch[i].match(/(\d+)/)
        if (idMatch) {
          const mediaId = parseInt(idMatch[1], 10)
          if (i < imageUrls.length) {
            imageUrls[i].mediaId = mediaId
          } else {
            imageUrls.push({ url: '', mediaId })
          }
        }
      }
    }
  }
  return imageUrls.filter((img) => img.url)
}

// ---------------------------------------------------------------------------
// Proactive Health Context — Sprint 24
// ---------------------------------------------------------------------------

/**
 * Lightweight health context gathered at session start.
 * This provides LEO with situational awareness without the user asking.
 */
async function gatherHealthContext(
  payload: import('payload').Payload,
  tenantId: number,
): Promise<{
  healthDigest: string
  cooSuffix: string
} | null> {
  try {
    const tenant = await payload.findByID({
      collection: 'tenants',
      id: tenantId,
      depth: 0,
      overrideAccess: true,
    })
    if (!tenant) return null

    const createdAt = (tenant as any).createdAt || new Date().toISOString()
    const created = new Date(createdAt)
    const daysSinceCreation = Math.floor((Date.now() - created.getTime()) / (1000 * 60 * 60 * 24))
    const stage: EnterpriseStage = daysSinceCreation <= 90 ? 'BIRTH' : daysSinceCreation <= 365 ? 'GROWTH' : 'ACTIVE'
    const daysInStage = stage === 'BIRTH' ? 90 - daysSinceCreation : stage === 'GROWTH' ? 365 - daysSinceCreation : undefined

    // Detect node role — flagship if domain matches or setup flag
    const domain = (tenant as any)?.domains?.[0]?.domain || ''
    const isFlagship = domain === 'spacesangels.com' || Boolean((tenant as any)?.setup?.isFlagship) // Sprint 42: `as any` removable after type regen

    // Quick parallel queries for health metrics (non-blocking, best-effort).
    // COUNT, don't fetch: these six read only `.totalDocs`, and Payload's
    // `limit: 0` means UNLIMITED — the old find() fully hydrated every matching
    // row (with lateral joins on array fields) just to read a number, on every
    // LEO turn. `count()` issues a plain SELECT count(*). Bonus: count() on
    // orders never references the orders_fulfillment columns, so it succeeds
    // even where that table has schema drift (kendev, 260704) — the full find
    // did not. (productsRes still needs the docs, for inventory analysis.)
    // errorsRes = the hippocampus's first sense: this tenant's UNRESOLVED
    // error-level logs. Makes LEO aware of its own pain in the health digest.
    const [pendingOrdersRes, overdueOrdersRes, productsRes, pendingCommentsRes, draftPostsRes, spacesRes, membershipsRes, errorsRes] = await Promise.allSettled([
      // 'processing' only — OrderStatus has NO 'pending' value; querying it made
      // postgres reject the enum cast, so this count failed (→ false 0 + a
      // leo-health.query warning) on EVERY LEO turn. Processing = in-flight.
      payload.count({ collection: 'orders' as any, where: { and: [{ tenant: { equals: tenantId } }, { status: { equals: 'processing' } }] } as any, overrideAccess: true }),
      payload.count({ collection: 'orders' as any, where: { and: [{ tenant: { equals: tenantId } }, { status: { equals: 'processing' } }, { createdAt: { less_than: new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString() } }] } as any, overrideAccess: true }),
      payload.find({ collection: 'products' as any, where: { tenant: { equals: tenantId } } as any, limit: 200, depth: 0, overrideAccess: true, select: { inventory: true, _status: true } as any }),
      payload.count({ collection: 'comments', where: { and: [{ tenant: { equals: tenantId } }, { isApproved: { equals: false } }] } as any, overrideAccess: true }),
      payload.count({ collection: 'posts', where: { and: [{ tenant: { equals: tenantId } }, { _status: { equals: 'draft' } }] } as any, overrideAccess: true }),
      payload.count({ collection: 'spaces', where: { tenant: { equals: tenantId } } as any, overrideAccess: true }),
      payload.count({ collection: 'space-memberships', where: { tenant: { equals: tenantId } } as any, overrideAccess: true }),
      payload.count({ collection: 'application-logs' as any, where: { and: [{ tenantId: { equals: String(tenantId) } }, { level: { equals: 'error' } }, { resolved: { not_equals: true } }] } as any, overrideAccess: true }),
    ])

    // Log any failed health queries so they don't silently show false zeros
    // Rate-limited: only warn once per query name per deployment to avoid log spam
    const healthQueries = { pendingOrdersRes, overdueOrdersRes, productsRes, pendingCommentsRes, draftPostsRes, spacesRes, membershipsRes, errorsRes }
    for (const [name, result] of Object.entries(healthQueries)) {
      if (result.status === 'rejected' && !_healthQueryWarned.has(name)) {
        _healthQueryWarned.add(name)
        // Drizzle wraps the real pg error: its own message is the (huge) SQL,
        // while `cause` holds the actionable part ("column X does not exist").
        // Lead with the cause — the SQL-only version made the kendev orders
        // schema drift undiagnosable from logs (260704).
        const reason = (result as PromiseRejectedResult).reason as (Error & { cause?: Error }) | undefined
        const detail = reason?.cause?.message || reason?.message || String(reason)
        console.warn(`[LEO Health] ${name} query failed (using 0):`, detail.slice(0, 500))
        logError({
          level: 'warning',
          source: 'leo-health.query',
          message: `LEO health query ${name} failed (treated as 0)`,
          details: detail.slice(0, 1500),
          tenantId: tenantId ? String(tenantId) : undefined,
        }).catch(() => {})
      }
    }

    const pendingOrders = pendingOrdersRes.status === 'fulfilled' ? pendingOrdersRes.value.totalDocs : 0
    const overdueOrders = overdueOrdersRes.status === 'fulfilled' ? overdueOrdersRes.value.totalDocs : 0

    // Inventory analysis
    let lowStockProducts = 0
    let outOfStockProducts = 0
    if (productsRes.status === 'fulfilled') {
      for (const doc of productsRes.value.docs) {
        const d = doc as any
        if (d._status === 'draft') continue
        const inv = d.inventory
        if (!inv || typeof inv !== 'object') continue
        if (!inv.trackInventory || typeof inv.quantity !== 'number') continue
        if (inv.quantity <= 0) outOfStockProducts++
        else if (inv.quantity <= (inv.lowStockThreshold || 5)) lowStockProducts++
      }
    }

    const pendingComments = pendingCommentsRes.status === 'fulfilled' ? pendingCommentsRes.value.totalDocs : 0
    const draftPosts = draftPostsRes.status === 'fulfilled' ? draftPostsRes.value.totalDocs : 0
    const spaceCount = spacesRes.status === 'fulfilled' ? spacesRes.value.totalDocs : 0
    const memberCount = membershipsRes.status === 'fulfilled' ? membershipsRes.value.totalDocs : 0
    const unresolvedErrors = errorsRes.status === 'fulfilled' ? errorsRes.value.totalDocs : 0

    // Federation status
    const setup = (tenant as any)?.setup || {}
    const completedSteps: number[] = Array.isArray(setup?.wizardProgress?.completedSteps) ? setup.wizardProgress.completedSteps : []
    const federationStatus: 'connected' | 'pending' | 'unknown' = completedSteps.includes(8) ? 'connected' : setup.federationId ? 'pending' : 'unknown'
    const stripeConnected = Boolean((tenant as any)?.stripe?.accountId)

    // Determine node role (simplified — no board query to keep this lightweight)
    const nodeRole: NodeRole = isFlagship ? 'flagship_user' : 'member_node_admin'

    const healthDigest = buildHealthDigest({
      stage,
      daysSinceCreation,
      daysInStage: daysInStage != null && daysInStage > 0 ? daysInStage : undefined,
      pendingOrders,
      overdueOrders,
      lowStockProducts,
      outOfStockProducts,
      pendingComments,
      draftPosts,
      federationStatus,
      stripeConnected,
      spaceCount,
      memberCount,
      unresolvedErrors,
    })

    const cooSuffix = buildCOOPromptSuffix({
      stage,
      daysSinceCreation,
      nodeRole,
      isFlagship,
      isBoardMember: false, // Lightweight — skip board query at prompt build time
    })

    return { healthDigest, cooSuffix }
  } catch (err) {
    console.warn('[LEO Stream] Health context gathering failed (non-fatal):', err)
    return null
  }
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

export const leoStreamHandler: PayloadHandler = async (req) => {
  // Require authenticated user
  if (!req.user) {
    return Response.json({ message: 'Unauthorized' }, { status: 401 })
  }

  // Rate limit: 5 streaming requests/min per user (SSE streams are expensive)
  const rateLimited = applyRateLimit(req, 'leo_stream')
  if (rateLimited) return rateLimited

  // Parse body
  let body: Record<string, unknown>
  try {
    body = (await (req as Request).json()) as Record<string, unknown>
  } catch {
    return Response.json({ message: 'Invalid JSON body' }, { status: 400 })
  }

  const {
    message,
    conversationId,
    channelSlug,
    spaceId,
    images: bodyImages,
    pageContext: rawPageContext,
    wizardStep,
    wizardContext: rawWizardContext,
  } = body

  if(/^dm-\d+-\d+$/.test(String(channelSlug)))return Response.json({message:'Open private Leo separately.'},{status:403})
  const privateLeo=isLeoThread(channelSlug)
  const actor=privateLeo && req.user?.collection==='users' && typeof channelSlug==='string'
    ?await privateActor(req.payload,req.headers.get('host'),Number(req.user.id),Number(spaceId),channelSlug).catch(()=>null):null
  if(privateLeo&&!actor)return Response.json({message:'Reopen private Leo on this portal.'},{status:403})

  const pageContext: { pathname?: string; href?: string; title?: string } | null =
    rawPageContext && typeof rawPageContext === 'object'
      ? (rawPageContext as { pathname?: string; href?: string; title?: string })
      : null

  const isWizardMode = typeof wizardStep === 'number'
  const wizardContext: WizardContext =
    rawWizardContext && typeof rawWizardContext === 'object'
      ? (rawWizardContext as WizardContext)
      : {}

  // Parse image attachments — done BEFORE the empty-message guard so an
  // image-only turn (no typed text) is valid: "analyze this" IS the request.
  const userImages: Array<{ url: string; mediaId?: number; alt?: string }> = []
  if (Array.isArray(bodyImages)) {
    for (const img of bodyImages) {
      if (img && typeof img === 'object' && typeof (img as Record<string, unknown>).url === 'string') {
        userImages.push(img as { url: string; mediaId?: number; alt?: string })
      }
    }
  }

  // An image can arrive with a URL but no media id, and then LEO can SEE the
  // picture while having nothing to hand a tool that takes a mediaId — the
  // model calls analyze_image with empty args and the turn dies on
  // "mediaId is required". The dashboard chat only learns an id when the
  // message TEXT happens to contain "Media ID: 123", which normal attachments
  // never do. Rather than teach every client to send it, recover it here from
  // the filename in the URL: one indexed lookup, and every client benefits.
  const needsId = userImages
    .filter((img) => img.mediaId == null)
    .map((img) => {
      let filename = ''
      try {
        filename = decodeURIComponent(
          new URL(img.url, 'https://x.invalid').pathname.split('/').pop() || '',
        )
      } catch {
        /* an unparseable url simply stays without an id */
      }
      return { img, filename }
    })
    .filter((pair) => pair.filename)

  if (needsId.length > 0) {
    try {
      const found = await req.payload.find({
        collection: 'media',
        where: { filename: { in: needsId.map((p) => p.filename) } },
        limit: needsId.length,
        depth: 0,
        select: { filename: true },
        overrideAccess: true,
      })
      const byName = new Map(
        (found.docs as Array<{ id: number; filename?: string }>).map((d) => [d.filename, d.id]),
      )
      for (const { img, filename } of needsId) {
        const id = byName.get(filename)
        if (typeof id === 'number') img.mediaId = id
      }
    } catch {
      // Non-fatal: vision still works off the URL; only the media TOOLS stay
      // unavailable for this turn — which is exactly where we already were.
    }
  }

  const hasText = typeof message === 'string' && message.trim().length > 0
  if (!hasText && userImages.length === 0) {
    return Response.json({ message: 'Missing or empty: message' }, { status: 400 })
  }
  // Image-only turn: give the model a default instruction so downstream code that
  // assumes a non-empty prompt (and the vision call) has something to work with.
  const effectiveMessage: string = hasText ? (message as string) : 'Please analyze the attached image(s).'

  // Enforce message length limit — prevents abuse and keeps within LLM context bounds
  const MAX_LEO_MESSAGE_LENGTH = 50_000
  if (effectiveMessage.length > MAX_LEO_MESSAGE_LENGTH) {
    return Response.json(
      { message: `Message too long (${effectiveMessage.length} chars). Maximum is ${MAX_LEO_MESSAGE_LENGTH}.` },
      { status: 400 },
    )
  }

  // Resolve conversationId early — needed for slash command SSE responses
  const resolvedConversationId =
    typeof conversationId === 'string' ? conversationId : `conv_${Date.now()}`

  // ─── Slash Commands ──────────────────────────────────────────────────────
  const trimmedMsg = effectiveMessage.trim()
  if (trimmedMsg.startsWith('/')) {
    const reqUser = req.user as unknown as Record<string, unknown> | undefined
    const slashRoles = !privateLeo && Array.isArray(reqUser?.roles) ? (reqUser.roles as string[]) : undefined
    const cmdResult = await handleSlashCommand(trimmedMsg, slashRoles)
    if (cmdResult) {
      // Return slash command response as a quick SSE stream
      const cmdEncoder = new TextEncoder()
      const cmdStream = new ReadableStream({
        start(ctrl) {
          ctrl.enqueue(cmdEncoder.encode(sseEvent('start', { conversationId: resolvedConversationId })))
          ctrl.enqueue(cmdEncoder.encode(sseEvent('delta', { text: cmdResult })))
          ctrl.enqueue(cmdEncoder.encode(sseEvent('done', { text: cmdResult, agentName: 'System' })))
          ctrl.close()
        },
      })
      return new Response(cmdStream, {
        headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' },
      })
    }
  }

  // ─── Node channel brokering ──────────────────────────────────────────────
  // A channel whose slug is `node:{endeavor}:{nodeId}` is the bus segment bound
  // to one specific Merlin node. A message here is answered by THAT node's local
  // brain, not Core LEO — the slug convention IS the routing decision (config-free
  // per the 99% doctrine; no toggle to forget). Tunnel dispatch returns the reply
  // synchronously; an offline node falls back to the bus and replies later.
  const nodeChannel = parseNodeChannelSlug(channelSlug)
  if (nodeChannel) {
    const { endeavor, nodeId } = nodeChannel
    const nodeEncoder = new TextEncoder()
    const nodeStream = new ReadableStream({
      async start(ctrl) {
        try {
          const result = await brokerNodeChat(req.payload, req.user, {
            endeavor,
            nodeId,
            message: effectiveMessage.trim(),
            conversationId: resolvedConversationId,
          })

          let replyText: string
          let persistedId: number | undefined

          if (result.via === 'tunnel') {
            replyText = (result.response || '').trim() || '(the node returned an empty reply)'
            // Persist the node's answer so it's durable and broadcasts to the OTHER
            // subscribers of this channel. We echo the created id in the `start` event
            // below so the originating client reconciles its SSE stream against the
            // create-broadcast (same dedupe contract the Core-LEO path uses).
            const persistSpace = result.spaceId ?? (spaceId ? Number(spaceId) : undefined)
            if (persistSpace && result.response?.trim()) {
              try {
                const saved = await req.payload.create({
                  collection: 'messages',
                  data: {
                    content: wrapTextContent(replyText),
                    space: persistSpace,
                    channel: channelSlug,
                    messageType: 'ai_agent',
                    ...(result.tenantId ? { tenant: result.tenantId } : {}),
                    metadata: { streaming: false, node: nodeId, endeavor, via: 'tunnel' },
                  } as any,
                  overrideAccess: true,
                })
                persistedId = saved.id as number
              } catch (e) {
                console.warn('[LEO Stream] node reply persist failed:', e)
              }
            }
          } else if (result.via === 'bus') {
            // No synchronous text — the node will post its own reply on the bus when
            // it picks up the command; that create broadcasts on its own. We only
            // acknowledge dispatch here (ephemeral, not persisted).
            const onlineNote = result.online
              ? 'It just picked up the request and will reply here in a moment.'
              : 'It looks offline right now — the request is queued and it will reply here when it reconnects.'
            replyText = `⏳ Dispatched to node **${nodeId}**. ${onlineNote}`
          } else {
            replyText = `⚠️ Couldn't reach node **${nodeId}**: ${result.error || 'unknown error'}`
          }

          ctrl.enqueue(nodeEncoder.encode(sseEvent('start', {
            conversationId: resolvedConversationId,
            ...(persistedId ? { messageId: persistedId } : {}),
          })))
          ctrl.enqueue(nodeEncoder.encode(sseEvent('delta', { text: replyText })))
          ctrl.enqueue(nodeEncoder.encode(sseEvent('done', {
            text: replyText,
            agentName: nodeId,
            via: result.via,
            ...(result.toolsUsed ? { toolsUsed: result.toolsUsed } : {}),
          })))
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e)
          const errText = `⚠️ Node routing error: ${msg}`
          ctrl.enqueue(nodeEncoder.encode(sseEvent('start', { conversationId: resolvedConversationId })))
          ctrl.enqueue(nodeEncoder.encode(sseEvent('delta', { text: errText })))
          ctrl.enqueue(nodeEncoder.encode(sseEvent('done', { text: errText, agentName: nodeId, via: 'error' })))
        }
        ctrl.close()
      },
    })
    return new Response(nodeStream, {
      headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' },
    })
  }

  // Check if we have any LLM backend available
  const useGateway = isGatewayAvailable()
  const client = useGateway ? null : getAnthropicClient()
  if (!useGateway && !client) {
    return Response.json({ message: 'Streaming unavailable — no LLM backend configured' }, { status: 503 })
  }

  // Resolve tenant
  let tenantId: number | undefined
  let tenantAiConfig: Record<string, unknown> | undefined
  const tenantSlug =
    actor?.slug || req.headers.get('x-tenant-id') || process.env.DEFAULT_TENANT_SLUG || 'default'

  if (tenantSlug) {
    try {
      const tenants = await req.payload.find({
        collection: 'tenants',
        where: { slug: { equals: tenantSlug } },
        limit: 1,
        depth: 0,
        overrideAccess: true,
      })
      const tenantDoc = tenants.docs?.[0] as any
      tenantId = tenantDoc?.id

      // Honour the active-endeavor switch. Without this LEO resolved its tenant
      // from the x-tenant-id header alone, so switching portals in the dashboard
      // changed what you SAW but not what LEO WROTE TO — ask it to add a service
      // while standing in your customer's portal and the service landed on your
      // own. That mismatch is why five separate tools grew a `tenantSlug`
      // parameter; with the switch honoured here, those become explicit
      // overrides rather than the only way to aim a tool.
      try {
        const { resolveActiveTenantFromCookieHeader } = await import('@/utilities/resolveActiveTenant')
        const active = await resolveActiveTenantFromCookieHeader(
          req.headers.get('cookie'),
          (req as { user?: { id: number | string; roles?: unknown } }).user ?? null,
          tenantId,
        )
        if (!actor && active != null) tenantId = active
      } catch {
        /* never fail a chat turn over a context switch — stay on the host tenant */
      }
      // Sprint 44: extract AI config for multi-provider routing
      if (tenantDoc?.aiConfig) {
        const ac = tenantDoc.aiConfig
        tenantAiConfig = {
          anthropicApiKey: ac.anthropicApiKey || undefined,
          openrouterApiKey: ac.openrouterApiKey || undefined,
          openaiApiKey: ac.openaiApiKey || undefined,
          googleAiApiKey: ac.googleAiApiKey || undefined,
          cloudflareAccountId: ac.cloudflareAccountId || undefined,
          cloudflareAiToken: ac.cloudflareAiToken || undefined,
          preferredImageProvider: ac.preferredImageProvider || 'auto',
        }
      }
    } catch {
      // Non-critical
    }
  }

  if(actor && tenantId!==actor.tenantId)return Response.json({message:'Portal context changed.'},{status:403})
  // Only the validated private DM can read or change these account preferences. No model call or channel broadcast.
  if(!isWizardMode&&!userImages.length&&exploreIntent(trimmedMsg)){
    const text=await exploreReply(req.payload,actor,Number(req.user?.id),trimmedMsg)
      .catch(()=>'I could not verify that action. Refresh your briefing and check before retrying.')||'Please reopen this portal.'
    return new Response([
      sseEvent('start',{conversationId:resolvedConversationId}),
      sseEvent('delta',{text}),
      sseEvent('done',{text,agentName:'Leo'})
    ].join(''),{headers:{'Content-Type':'text/event-stream','Cache-Control':'private, no-store, no-transform'}})
  }
  // Extract user context
  const user = req.user as unknown as Record<string, unknown> | undefined
  const userName = (user?.name as string) || undefined
  const userEmail = (user?.email as string) || undefined
  const userRoles = Array.isArray(user?.roles) ? (user.roles as string[]) : undefined

  // Tool subsetting: confirmed non-admins don't get admin/destructive tool
  // schemas (they can't call them anyway) — trims the prompt + removes footguns.
  const availableTools = selectToolsForUser(LEO_TOOLS, userRoles).filter(t=>!actor||allowedPortalTool(t.name,actor.role))

  // Resolve agent
  let agent: { displayName?: string; name?: string; personality?: string; capabilities?: string[]; agentType?: string } | null = null
  if (tenantId) {
    try {
      agent = await routeToAgent(req.payload, {
        tenantId,
        channelSlug: typeof channelSlug === 'string' ? channelSlug : undefined,
        messageText: effectiveMessage.trim(),
      })
    } catch {
      // Use defaults
    }
  }

  const agentName = agent?.displayName || agent?.name || 'LEO'
  const personality = agent?.personality || 'Friendly, helpful, and knowledgeable.'
  const capabilities = agent?.capabilities || []

  const resolvedChannel = typeof channelSlug === 'string' ? channelSlug : 'general'
  const resolvedSpaceId = spaceId ? Number(spaceId) : undefined

  // The SPACE owns which tenant a message belongs to — not the portal the
  // request came in on. A DM thread is deliberately tenant-transcendent (see
  // the multi-tenant plugin notes in payload.config.ts: one thread per
  // conversation, across portals), so asking Nimue a question from the Kessela
  // portal writes into a space that belongs to a different tenant.
  //
  // Stamping the REQUEST's tenant on that message made the plugin's relationship
  // filters reject the doc — "The following fields are invalid: Space, Channel
  // Ref" — and the whole reply was lost. 260728: Ken asked for a joke from the
  // Kessela portal, got one on the card, and the thread showed his question with
  // no answer under it. 925 characters, silently dropped.
  let persistTenantId = tenantId
  if (resolvedSpaceId) {
    try {
      const space = await req.payload.findByID({
        collection: 'spaces',
        id: resolvedSpaceId,
        depth: 0,
        select: { tenant: true },
        overrideAccess: true,
      })
      const owner = (space as { tenant?: number | { id?: number } } | null)?.tenant
      const ownerId = typeof owner === 'object' && owner ? owner.id : owner
      if (typeof ownerId === 'number') persistTenantId = ownerId
    } catch {
      // Fall back to the request's tenant — the beforeChange hook still derives
      // one from the space, and a wrong guess here is no worse than before.
    }
  }

  // Build system prompt
  const phase = isWizardMode ? 'enterprise-setup-wizard' : 'general'
  const baseSystemPrompt = buildStreamingSystemPrompt({
    agentName,
    personality,
    capabilities,
    hasDataAccess: true,
    userName,
    userEmail,
    userRoles,
    phase,
  })

  // Sprint 24: Proactive health context injection (non-wizard mode only)
  let systemPrompt: string
  if (isWizardMode) {
    systemPrompt = baseSystemPrompt + buildWizardSystemPromptSuffix(wizardStep as number, wizardContext)
  } else if (tenantId) {
    // Gather health context for COO mode — lightweight, non-blocking
    const healthCtx = await gatherHealthContext(req.payload, tenantId)
    if (healthCtx) {
      systemPrompt = baseSystemPrompt + '\n\n' + healthCtx.cooSuffix + '\n\n' + healthCtx.healthDigest
    } else {
      systemPrompt = baseSystemPrompt
    }
  } else {
    systemPrompt = baseSystemPrompt
  }

  if(req.user?.collection==='users' && tenantId && persistTenantId===tenantId){
    const {focusContext}=await import('@/services/portalFocus')
    systemPrompt+=await focusContext(req.payload,tenantId,Number(req.user.id),resolvedSpaceId,resolvedChannel).catch(()=>'')
    const {placeContext}=await import('@/services/placeContext')
    systemPrompt+=await placeContext(req.payload,req.user.id,tenantId,resolvedSpaceId,resolvedChannel,userImages).catch(()=>'')
  }
  if(!privateLeo && req.user?.collection==='users' && userRoles?.includes('super_admin')){
    systemPrompt += await personalContext(req.payload,req.user.id,resolvedSpaceId,resolvedChannel).catch(()=>'')
  }
  if(asksForCosts(effectiveMessage))systemPrompt+=' For explicit private merchant questions use query_products with merchantComparison true. Report USD cents as dollars. Compare shipping scenarios, clearly mark unknowns and respect access denials. Never publish this information or use it in other tools.'
  if(tenantId && req.user?.collection==='users' && userRoles?.includes('super_admin') && /supplier|commerce brief|product idea|shoppable|profit margin|what (should|could) (we|i) sell/i.test(effectiveMessage)){
    const {commerceContext}=await import('@/services/commerceContext')
    systemPrompt+=await commerceContext(req.payload,tenantId).catch(()=>'')
  }
  if(!privateLeo && tenantId && [1,45,46,50].includes(tenantId) && /field notes|my lunch break|mlb archive|haunted moon|research recap/i.test(effectiveMessage)){
    systemPrompt+=' For archive comparisons call query_knowledge with query "daily field notes". Cite original timestamps. Archive claims are unverified. Keep fictional prompts distinct.'
  }
  if(tenantId===46 && /research|recap|stand[s]? out|outlier|edge case|unusual|favorites?|liked videos|field notes|analy[sz]|analysis|what.s new/i.test(effectiveMessage)){
    const {researchContext}=await import('@/services/researchDesk')
    systemPrompt += await researchContext(req.payload,false).then(context=>context+' Use query_knowledge with query "research recap" for source summaries before analyzing claims.').catch(()=>'')
  }
  if (availableTools.some(t => t.name === 'update_page' || t.name === 'update_post')) {
    systemPrompt += '\nFor changes to layout blocks use update_page or update_post with layoutAction=inspect first. Use the current document or pageSlug=home for Home. Then add, move by blockId, or reorder by blockOrder with the returned layoutVersion. Use blockType=recentPosts for an ordinary post feed, not episodeNavigator. For Street Sign campaign performance use update_page campaignAction=report, campaignDays, allPortals only for an explicit combined report. For rotation changes report first and use the matching update_page or update_post with blockId=placement, campaignRevision and campaignAction=save, pause or resume. Use discover and a pageSlug or post slug for a new campaign, then save at revision 0. Use campaignConfig.name, paused, starts, ends and variants with weights. Preserve every other variation. Use exact supplied destinations, never invent paid links. Re-read the report to verify changes. Campaign variants override the original placement. For Street Signs inspect with blockType=streetSign, then add with title, description, url, label, kind and theme inside blockData. To change or pause use layoutAction=configure, blockType=streetSign, blockId and changed blockData. Use affiliate or sponsored for commercial links. Never invent affiliate URLs. Default to appending. Never rewrite the body to insert a block. Read the saved order before reporting success.'
  }
  // Live Current-Page Awareness: resolve what page/post/admin doc the user is viewing
  // right now so conversational requests like "add a gallery to this page" edit THIS
  // exact page directly instead of guessing or creating an unrelated draft post.
  try {
    const referer = req.headers?.get?.('referer') || ''
    let rawPath = typeof pageContext?.pathname === 'string' ? pageContext.pathname.trim() : ''
    if (!rawPath && referer) {
      try {
        rawPath = new URL(referer).pathname
      } catch {
        /* ignore invalid referer */
      }
    }
    if (rawPath) {
      // Strip optional 2-letter locale prefix (e.g. /en/about -> /about)
      const cleanPath = rawPath.replace(/^\/[a-z]{2}(?=\/|$)/i, '') || '/'
      const screenTitle = typeof pageContext?.title === 'string' ? pageContext.title.trim() : ''
      const contextLines: string[] = [
        '## 📍 Current Screen / Page Context (LIVE)',
        `- Current URL path: \`${cleanPath}\`${screenTitle ? ` (Browser title: "${screenTitle}")` : ''}`,
      ]

      let resolvedDocSummary: string | null = null
      const adminMatch = cleanPath.match(/^\/admin\/collections\/(pages|posts)\/([^/?#]+)/i)
      const postMatch = cleanPath.match(/^\/posts\/([^/?#]+)/i)

      if (adminMatch && adminMatch[1] && adminMatch[2] && adminMatch[2] !== 'create') {
        const col = adminMatch[1].toLowerCase() as 'pages' | 'posts'
        const docId = adminMatch[2]
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const doc = (await (req.payload.findByID as any)({
          collection: col,
          id: /^\d+$/.test(docId) ? Number(docId) : docId,
          depth: 0,
          overrideAccess: false, req, user:req.user,
        }).catch(() => null)) as Record<string, any> | null
        if (doc && Number(typeof doc.tenant==='object'?doc.tenant?.id:doc.tenant)===Number(tenantId)) {
          const blocks = Array.isArray(doc.layout)
            ? doc.layout.map((b: { blockType?: string }) => b?.blockType || 'block').join(', ')
            : 'none'
          resolvedDocSummary = `- Active CMS Document: collection=\`${col}\`, id=\`${doc.id}\`, slug=\`${doc.slug || ''}\`, title="${doc.title || ''}", status=\`${doc._status || 'published'}\`, layout blocks=[${blocks}]`
        }
      } else if (postMatch && postMatch[1] && tenantId) {
        const found = await req.payload.find({
          collection: 'posts',
          where: {
            and: [
              { tenant: { equals: tenantId } },
              { slug: { equals: decodeURIComponent(postMatch[1]) } },
            ],
          } as never,
          limit: 1,
          depth: 0,
          overrideAccess: false, req, user:req.user,
        }).catch(() => null)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const doc = found?.docs?.[0] as Record<string, any> | undefined
        if (doc && Number(typeof doc.tenant==='object'?doc.tenant?.id:doc.tenant)===Number(tenantId)) {
          const blocks = Array.isArray(doc.layout)
            ? doc.layout.map((b: { blockType?: string }) => b?.blockType || 'block').join(', ')
            : 'none'
          resolvedDocSummary = `- Active Blog Post (for edits use this existing id, preserve unrelated blocks, confirm ambiguous photo selections and never assume the upload date is the capture date): collection=\`posts\`, id=\`${doc.id}\`, slug=\`${doc.slug || ''}\`, title="${doc.title || ''}", status=\`${doc._status || 'published'}\`, layout blocks=[${blocks}]`
        }
      } else if (
        tenantId &&
        !cleanPath.startsWith('/dashboard') &&
        !cleanPath.startsWith('/admin') &&
        !cleanPath.startsWith('/api') &&
        !cleanPath.startsWith('/spaces') &&
        !cleanPath.startsWith('/login')
      ) {
        const candidateSlug = cleanPath === '/' ? 'home' : decodeURIComponent(cleanPath.replace(/^\/+|\/+$/g, ''))
        const found = await req.payload.find({
          collection: 'pages',
          where: {
            and: [
              { tenant: { equals: tenantId } },
              { slug: { equals: candidateSlug } },
            ],
          } as never,
          limit: 1,
          depth: 0,
          overrideAccess: false, req, user:req.user,
        }).catch(() => null)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const doc = found?.docs?.[0] as Record<string, any> | undefined
        if (doc && Number(typeof doc.tenant==='object'?doc.tenant?.id:doc.tenant)===Number(tenantId)) {
          const blocks = Array.isArray(doc.layout)
            ? doc.layout.map((b: { blockType?: string }) => b?.blockType || 'block').join(', ')
            : 'none'
          resolvedDocSummary = `- Active Static Page: collection=\`pages\`, id=\`${doc.id}\`, slug=\`${doc.slug || ''}\`, title="${doc.title || ''}", status=\`${doc._status || 'published'}\`, layout blocks=[${blocks}]`
        }
      }

      if (resolvedDocSummary) {
        contextLines.push(resolvedDocSummary)
        contextLines.push(
          '- **ACTION RULE:** When the user says "this page", "this post", "on this page", "here", or asks to add/append/prune a gallery, swap the hero image (`generateHeroImage: true`), or revert a bad take (`manage_revisions`), you ALREADY know the exact `collection` and `id` above — act on THIS document directly without saying you cannot see their screen. After modifying the active page/post, emit `emit_client_directive({ type: "refresh_page" })` so their browser updates live.',
        )
      }
      systemPrompt += '\n\n' + contextLines.join('\n')
    }
  } catch {
    // Non-fatal: never block LEO streaming if page context resolution fails
  }

  // Fetch conversation history
  const historyMessages = resolvedSpaceId
    ? await fetchConversationHistory(req.payload, resolvedSpaceId, resolvedChannel,actor?.tenantId)
    : []

  // ─── Pre-create LEO response message (empty) ────────────────────────
  // Create the message record BEFORE streaming so partial responses survive
  // connection drops, timeouts, or unexpected stream termination.
  let preCreatedMsgId: number | undefined
  let leoUserId: number | undefined
  if (resolvedSpaceId) {
    try {
      if (tenantSlug) {
        const leoEmail = leoSystemUserEmail(tenantSlug)
        const leoUsers = await req.payload.find({
          collection: 'users',
          where: { and: [{ email: { equals: leoEmail } }, { isSystemUser: { equals: true } }] },
          limit: 1,
          depth: 0,
          overrideAccess: true,
        })
        leoUserId = leoUsers.docs?.[0]?.id
        // Fallback: try legacy email pattern during migration
        if (!leoUserId) {
          const legacyLeo = await req.payload.find({
            collection: 'users',
            where: { and: [{ email: { equals: leoLegacyEmail(tenantSlug) } }, { isSystemUser: { equals: true } }] },
            limit: 1, depth: 0, overrideAccess: true,
          })
          leoUserId = legacyLeo.docs?.[0]?.id
        }
      }

      // Self-heal any placeholder a previous turn abandoned. If a turn stalls
      // before its error path runs — a provider that never answers, an image
      // fetch with no timeout, a container restart mid-stream — the "..." it
      // posted stays in the channel forever, because the only code that clears
      // it lives at the end of the turn that died. Nothing else ever revisits
      // it. Clearing stale ones here means the next message in the channel
      // repairs the last failure, with no cron and no new endpoint.
      try {
        const stale = await req.payload.find({
          collection: 'messages',
          where: {
            and: [
              { channel: { equals: resolvedChannel } },
              { 'metadata.streaming': { equals: true } },
              { createdAt: { less_than: new Date(Date.now() - 5 * 60 * 1000).toISOString() } },
            ],
          },
          limit: 10,
          depth: 0,
          overrideAccess: true,
        })
        for (const m of stale.docs as Array<{ id: number }>) {
          await req.payload.update({
            collection: 'messages',
            id: m.id,
            data: {
              content: wrapTextContent(
                "⚠️ LEO didn't finish answering that one — the request stalled before it could reply. Ask again and it will retry.",
              ),
              metadata: { streaming: false, error: true, abandoned: true },
            } as any,
            overrideAccess: true,
            context: { skipMessageVersioning: true },
          }).catch(() => {})
        }
      } catch {
        /* never block a new turn on cleaning up an old one */
      }

      const placeholder = await req.payload.create({
        collection: 'messages',
        data: {
          content: wrapTextContent('...'),
          space: resolvedSpaceId,
          channel: resolvedChannel,
          messageType: 'ai_agent',
          // Pass tenant explicitly (already resolved above) so the persist never
          // depends on the setTenantFromSpace hook's space lookup — when that lookup
          // fails, the required-tenant validator throws and the reply is silently
          // lost ("LEO reply vanishes on refresh"). Hook stays as the fallback.
          ...(persistTenantId ? { tenant: persistTenantId } : {}),
          ...(leoUserId ? { author: leoUserId } : {}),
          metadata: { streaming: true, model: resolveModelId() },
        } as any,
        overrideAccess: true,
      })
      preCreatedMsgId = placeholder.id as number
    } catch (preCreateErr) {
      console.warn('[LEO Stream] Failed to pre-create message:', preCreateErr)
      // Non-fatal — fall back to save-on-end
    }
  }

  // Create SSE stream
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      // fullText lives outside try/catch so partial responses survive errors
      let fullText = ''
      let hadError = false
      let streamErrorDetail: string | undefined
      let streamTelemetry: AiResponseTelemetry | undefined
      let streamBilledToTenantKey = false
      // Media doc ids Leo generated this turn (both provider paths) — attached to
      // the persisted assistant message so generated images land in the gallery.
      let streamGeneratedMediaIds: number[] = []

      /**
       * Streaming to a client that has gone away must never destroy the turn.
       *
       * Once the controller closes — the client navigated off, the tab slept, a
       * proxy dropped the connection — every later enqueue throws "Invalid state:
       * Controller is already closed". That throw propagated out of the turn and
       * killed it BEFORE it persisted the assistant message, so the reply
       * vanished entirely rather than simply not being watched. Observed 260726:
       * the gateway logged a primary-model failure and the fallback died on a
       * closed controller, leaving no message at all.
       *
       * The SSE frame is a nice-to-have; the saved message is the product. The
       * heartbeat below keeps its own raw enqueue on purpose — it USES the throw
       * to notice closure and clear its interval.
       */
      let streamClosed = false
      const safeEnqueue = (chunk: Uint8Array): void => {
        if (streamClosed) return
        try {
          controller.enqueue(chunk)
        } catch {
          // Client gone. Remember it so we stop trying, and keep working so the
          // message still persists.
          streamClosed = true
        }
      }

      // SSE heartbeat — keeps connection alive through proxies (Cloudflare, Vercel, ALBs)
      // Sends a comment line every 15s, which SSE clients silently ignore.
      const heartbeat = setInterval(() => {
        try {
          safeEnqueue(encoder.encode(': heartbeat\n\n'))
        } catch {
          // Stream already closed — clean up
          clearInterval(heartbeat)
        }
      }, 15_000)

      try {
        safeEnqueue(encoder.encode(sseEvent('start', {
          conversationId: resolvedConversationId,
          ...(preCreatedMsgId ? { messageId: preCreatedMsgId } : {}),
        })))

        // ─── Model Escalation Rhythm ─────────────────────────────────
        // Count user turns in conversation history to determine if this is
        // a "deep think" escalation round (e.g., every 5th turn uses a
        // more powerful model for complex reasoning).
        const userTurnCount = historyMessages.filter(m => m.role === 'user').length + 1 // +1 for current message

        // Resolve escalation strategy — per-agent override (dedicated field or responseRules fallback)
        const agentStrategy = parseAgentEscalation(
          (agent as any)?.modelStrategy || (agent as any)?.responseRules?.modelStrategy || null,
        )
        const escalationStrategy = agentStrategy || DEFAULT_ESCALATION
        const cadence = getEscalatedComplexity(userTurnCount, escalationStrategy)
        const task = leoTaskTier(effectiveMessage, userRoles)
        const escalatedTier = process.env.LEO_TASK_ROUTING === 'off' ? cadence
          : agentStrategy ? liftComplexity(task, cadence) : task
        const isEscalationRound = escalatedTier === 'critical'

        if (useGateway) {
          // ─── Path 1: Vercel AI Gateway via AI SDK ───────────────────
          try {
            const gwResult = await streamViaGateway({
              controller,
              encoder,
              systemPrompt,
              historyMessages,
              userMessage: effectiveMessage.trim(),
              userImages,
              payload: req.payload,
              tenantId,
              resolvedSpaceId,
              userId: req.user?.id as number | undefined,
              isWizardMode,
              wizardStep: wizardStep as number,
              turnNumber: userTurnCount,
              complexity: escalatedTier,
              isEscalationRound,
              tenantAiConfig,
              availableTools,
              resolvedChannel,
              userRoles,
              imageOnlyTurn: userImages.length > 0 && !hasText,
            })
            fullText = gwResult.text
            streamTelemetry = gwResult.telemetry
            streamBilledToTenantKey = gwResult.billedToTenantKey ?? false
            streamGeneratedMediaIds = gwResult.generatedMediaIds ?? []
            if (gwResult.hadStreamError) {
              hadError = true
              streamErrorDetail = gwResult.errorMessage
              // Error PARTS (e.g. Groq "request too large") don't throw, so the
              // outer catch's logError never fires — log here so the real cause
              // lands in application-logs + the AI Bus errors channel.
              if (!fullText.trim()) {
                logError({
                  source: 'leo-stream.model',
                  message: `LLM stream error: ${streamErrorDetail || 'unknown error'}`,
                  details: streamErrorDetail,
                  tenantId: tenantId ? String(tenantId) : undefined,
                  userId: req.user?.id as number | undefined,
                }).catch(() => {})
              }
            }
          } catch (gwErr) {
            // Gateway failed — log to AI Bus then try Anthropic fallback
            const gwErrMsg = gwErr instanceof Error ? gwErr.message : String(gwErr)
            logError({
              level: 'warning',
              source: 'leo-stream.gateway',
              message: `AI Gateway primary model failed, falling back to Sonnet: ${gwErrMsg}`,
              details: gwErr instanceof Error ? gwErr.stack : String(gwErr),
              statusCode: (gwErr as { status?: number })?.status,
              tenantId: tenantId ? String(tenantId) : undefined,
              userId: req.user?.id as number | undefined,
            }).catch(() => {})
            const fallbackClient = getAnthropicClient()
            if (fallbackClient) {
              console.warn('[LEO Stream] Gateway failed, falling back to Anthropic:', gwErrMsg)
              const result = await streamViaAnthropic({
                controller,
                encoder,
                client: fallbackClient,
                systemPrompt,
                historyMessages,
                userMessage: effectiveMessage.trim(),
                userImages,
                payload: req.payload,
                tenantId,
                resolvedSpaceId,
                userId: req.user?.id as number | undefined,
                isWizardMode,
                wizardStep: wizardStep as number,
                tenantSlug,
                tenantAiConfig,
                availableTools,
                resolvedChannel,
                userRoles,
              })
              fullText = result.fullText
              streamGeneratedMediaIds = result.generatedMediaIds ?? []
            } else {
              throw gwErr // No fallback available
            }
          }
        } else {
          // ─── Path 2: Direct Anthropic SDK (fallback) ────────────────
          const result = await streamViaAnthropic({
            controller,
            encoder,
            client: client!,
            systemPrompt,
            historyMessages,
            userMessage: effectiveMessage.trim(),
            userImages,
            payload: req.payload,
            tenantId,
            resolvedSpaceId,
            userId: req.user?.id as number | undefined,
            isWizardMode,
            wizardStep: wizardStep as number,
            tenantSlug,
            tenantAiConfig,
            availableTools,
            resolvedChannel,
            userRoles,
          })
          fullText = result.fullText
          streamGeneratedMediaIds = result.generatedMediaIds ?? []
        }
      } catch (error) {
        hadError = true
        const errMsg = error instanceof Error ? error.message : 'Unknown error'
        streamErrorDetail = errMsg
        console.error('[LEO Stream] Error (all providers exhausted):', errMsg)
        safeEnqueue(encoder.encode(sseEvent('error', {
          message: `LEO encountered an error: ${errMsg}. Please try again.`,
          provider: 'gateway+fallback',
        })))
        logError({
          source: 'leo-stream',
          message: `Streaming LLM call failed (all providers exhausted): ${errMsg}`,
          details: error instanceof Error ? error.stack : String(error),
          statusCode: (error as { status?: number })?.status,
          tenantId: tenantId ? String(tenantId) : undefined,
          userId: req.user?.id as number | undefined,
        }).catch(() => {})
      }

      // ─── Persist: update pre-created message or create new one ──────
      let savedMessageId: number | undefined = preCreatedMsgId
      if (resolvedSpaceId && fullText.trim()) {
        // Strip navigation directives before persisting — they're ephemeral SSE-only
        const persistText = stripNavDirective(fullText)

        // Images Leo generated this turn → message attachments, so they surface in
        // the channel gallery (Files applet) + reuse picker and are linkable to a
        // page/post/product. Dedup ids; only present when a tool emitted a Media ID.
        const uniqueMediaIds = [...new Set(streamGeneratedMediaIds)]
        const generatedAttachments = uniqueMediaIds.length
          ? uniqueMediaIds.map((id) => ({ media: id }))
          : undefined

        const saveMessageRecord = async (includeAttachments: boolean) => {
          const attField = includeAttachments && generatedAttachments ? { attachments: generatedAttachments } : {}
          if (preCreatedMsgId) {
            // Update the pre-created placeholder with final content. This is the
            // streaming finalize, NOT an edit — skip message versioning so it never
            // shows "(edited)".
            await req.payload.update({
              collection: 'messages',
              id: preCreatedMsgId,
              data: {
                content: wrapTextContent(persistText),
                metadata: { streaming: false, model: resolveModelId(), partial: hadError, ...(streamTelemetry ?? {}) },
                ...attField,
              } as any,
              overrideAccess: true,
              context: { skipMessageVersioning: true },
            })
          } else {
            // Fallback: pre-create failed, save now
            const saved = await req.payload.create({
              collection: 'messages',
              data: {
                content: wrapTextContent(persistText),
                space: resolvedSpaceId,
                channel: resolvedChannel,
                messageType: 'ai_agent',
                // Pass tenant explicitly — see the placeholder-create note above.
                ...(persistTenantId ? { tenant: persistTenantId } : {}),
                metadata: { streaming: false, ...(streamTelemetry ?? {}) },
                ...(leoUserId ? { author: leoUserId } : {}),
                ...attField,
              } as any,
              overrideAccess: true,
            })
            savedMessageId = saved.id as number
          }
        }

        try {
          await saveMessageRecord(true)
        } catch (saveErr) {
          // If attachments.media failed Payload multi-tenant ValidationError, immediately
          // retry saving the full text + markdown images WITHOUT attachments so the
          // user's completed reply is NEVER wiped back to the "..." placeholder!
          if (generatedAttachments) {
            try {
              await saveMessageRecord(false)
              console.warn(
                '[LEO Stream] Saved response text without attachments after ValidationError:',
                saveErr instanceof Error ? saveErr.message : String(saveErr),
              )
            } catch (retryErr) {
              console.warn('[LEO Stream] Failed to persist response even without attachments:', retryErr)
              logError({
                source: 'leo-stream.persist',
                message: `Failed to save LEO response (${fullText.length} chars lost)`,
                details: `Response text: ${fullText.slice(0, 500)}...\nSave error: ${retryErr instanceof Error ? retryErr.message : String(retryErr)}`,
                tenantId: tenantId ? String(tenantId) : undefined,
                userId: req.user?.id as number | undefined,
              }).catch(() => {})
            }
          } else {
            console.warn('[LEO Stream] Failed to persist response:', saveErr)
            logError({
              source: 'leo-stream.persist',
              message: `Failed to save LEO response (${fullText.length} chars lost)`,
              details: `Response text: ${fullText.slice(0, 500)}...\nSave error: ${saveErr instanceof Error ? saveErr.message : String(saveErr)}`,
              tenantId: tenantId ? String(tenantId) : undefined,
              userId: req.user?.id as number | undefined,
            }).catch(() => {})
          }
        }
      } else if (resolvedSpaceId && !fullText.trim()) {
        // Empty completion. The hadError path already logged at the model layer;
        // but a BLANK response with NO error flag (the model returned 200 with zero
        // text — a common vision failure: it couldn't read the image, hit a content
        // filter, or stopped without emitting) used to vanish silently, so LEO's own
        // log scan came back clean. Log it so it's analyzable — the image count is
        // the key clue for triaging vision/multimodal issues.
        if (!hadError) {
          const finishReason = (streamTelemetry as { finishReason?: string } | undefined)?.finishReason
          logError({
            level: 'warning',
            source: 'leo-stream.empty',
            message: `LEO returned an empty response${userImages.length ? ` with ${userImages.length} image(s) attached` : ''}`,
            details: JSON.stringify(
              {
                model: resolveModelId(),
                imageCount: userImages.length,
                imageMediaIds: userImages.map((i) => i.mediaId).filter(Boolean),
                finishReason: finishReason ?? null,
                telemetry: streamTelemetry ?? null,
                channel: resolvedChannel,
              },
              null,
              2,
            ),
            tenantId: tenantId ? String(tenantId) : undefined,
            userId: req.user?.id as number | undefined,
          }).catch(() => {})
        }
        // Pre-created but no response generated — clean up the placeholder
        // or mark it as an error so it's visible
        try {
          // Attach the real provider error so it's readable in-chat (not a black
          // box). The detail also lives in the AI Bus errors channel via logError.
          const detail = streamErrorDetail ? `\n\n> ${streamErrorDetail.slice(0, 500)}` : ''
          // A turn that burned itself on tool calls and then said nothing is NOT
          // a vision failure — but that is what we told Ken on 260729, because an
          // attached image was the only thing this branch considered. The model
          // had ignored the image entirely and spent five calls on update_post
          // with empty arguments. Blaming the image sends the next person to
          // debug the wrong subsystem, so name the real shape first.
          // The turn's tool calls, from the telemetry the stream already recorded
          // (allToolNames lives inside streamViaGateway and isn't in scope here).
          const calledTools = (streamTelemetry as { toolCalls?: string[] } | undefined)?.toolCalls ?? []
          const toolNames = [...new Set(calledTools)]
          const spunOnTools = calledTools.length >= 3
          const errContent = hadError
            ? `⚠️ LEO couldn't complete this request.${detail}

_Try a shorter message — this often means the request was too large or a provider hit a rate limit. It will route to a larger model on the next try._`
            : spunOnTools
              ? `⚠️ LEO got stuck using its tools (${toolNames.join(', ')}) and never finished a reply. Ask again — this escalates to a stronger model.`
              : userImages.length
                ? `⚠️ I couldn't read that image — my current model may not support vision, or the image was too large. Try a smaller image, or tell me what's in it.`
                : 'LEO was unable to generate a response.'
          const errMeta = { streaming: false, error: true, model: resolveModelId(), errorDetail: streamErrorDetail, ...(streamTelemetry ?? {}) }
          if (preCreatedMsgId) {
            await req.payload.update({
              collection: 'messages',
              id: preCreatedMsgId,
              data: { content: wrapTextContent(errContent), metadata: errMeta } as any,
              overrideAccess: true,
              context: { skipMessageVersioning: true },
            })
          } else {
            // No placeholder (pre-create was skipped/failed) — CREATE the visible
            // error message so the empty response is never silent. Previously this
            // whole branch was gated on preCreatedMsgId, so an empty reply with no
            // placeholder vanished entirely ("message posts, LEO never replies").
            await req.payload.create({
              collection: 'messages',
              data: {
                content: wrapTextContent(errContent),
                space: resolvedSpaceId,
                channel: resolvedChannel,
                messageType: 'ai_agent',
                // Pass tenant explicitly — see the placeholder-create note above.
                ...(persistTenantId ? { tenant: persistTenantId } : {}),
                ...(leoUserId ? { author: leoUserId } : {}),
                metadata: errMeta,
              } as any,
              overrideAccess: true,
            })
          }
        } catch (cleanupErr) {
          console.error('[LEO Stream] Failed to update pre-created message with error state:', cleanupErr instanceof Error ? cleanupErr.message : cleanupErr)
        }
      }

      // Operating-Costs ledger — append this turn's AI cost (fire-and-forget,
      // fail-soft; no-ops until the cost-events table exists on this node).
      if (streamTelemetry && tenantId) {
        recordAiUsage(req.payload, {
          telemetry: streamTelemetry,
          tenantId,
          conversationId: resolvedConversationId ? String(resolvedConversationId) : undefined,
          userId: req.user?.id as number | undefined,
          messageRef: savedMessageId,
          billedToTenantKey: streamBilledToTenantKey,
        }).catch(() => {/* best-effort — never block SSE */})
      }

      // Send done event (even on error, if we have partial text)
      if (!hadError || fullText.trim()) {
        // LEO Navigation Bridge & Pattern 1 Client Directives — extract before stripping
        const navDirective = extractNavDirective(fullText)
        const clientDirectives = extractClientDirectives(fullText)
        const cleanText = stripClientDirectives(stripNavDirective(fullText))

        // Pheromone Grid — record the scent trail (fire-and-forget)
        // Note: toolName is unavailable here (tracked inside streamViaGateway).
        // The contextHash still produces useful differentiation via query + tenantSlug.
        if (navDirective && tenantId) {
          recordPheromoneTraversal(req.payload, {
            contextHash: hashPheromoneContext({ query: trimmedMsg, tenantSlug }),
            path: navDirective.path,
            toolName: undefined,
            tenantId,
          }).catch(() => {/* best-effort — never block SSE */})
        }

        safeEnqueue(
          encoder.encode(
            sseEvent('done', {
              text: cleanText,
              agentName,
              messageId: savedMessageId,
              conversationId: resolvedConversationId,
              ...(hadError ? { partial: true } : {}),
              ...(navDirective ? { navigateTo: navDirective } : {}),
              ...(clientDirectives.length > 0 ? { clientDirectives } : {}),
            }),
          ),
        )
      }

      clearInterval(heartbeat)
      controller.close()
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  })
}

// ---------------------------------------------------------------------------
// Path 1: Vercel AI Gateway streaming via AI SDK
// ---------------------------------------------------------------------------

async function streamViaGateway(opts: {
  controller: ReadableStreamDefaultController
  encoder: TextEncoder
  systemPrompt: string
  historyMessages: Anthropic.MessageParam[]
  userMessage: string
  userImages: Array<{ url: string; mediaId?: number; alt?: string }>
  payload: import('payload').Payload
  tenantId?: number
  resolvedSpaceId?: number
  userId?: number
  isWizardMode: boolean
  wizardStep: number
  /** Escalated complexity tier (from turn-based rhythm). Default: 'medium' */
  turnNumber?: number
  complexity?: TaskComplexity
  /** Whether this round is an escalation (deep think) round */
  isEscalationRound?: boolean
  /** Sprint 44: Per-tenant AI config for multi-provider routing */
  tenantAiConfig?: Record<string, unknown>
  /** Role-filtered tool subset (defaults to the full registry). */
  availableTools?: typeof LEO_TOOLS
  /** The channel LEO is answering in — threaded into the tool context. */
  resolvedChannel?: string
  /** Acting user's roles — threaded into the tool context for privileged-tool gates. */
  userRoles?: string[]
  /** True when the user attached image(s) and typed nothing. See the tool-subset filter. */
  imageOnlyTurn?: boolean
}): Promise<{ text: string; hadStreamError: boolean; errorMessage?: string; telemetry?: AiResponseTelemetry; billedToTenantKey?: boolean; generatedMediaIds?: number[] }> {
  const {
    controller, encoder, systemPrompt, historyMessages, userMessage,
    userImages, payload, tenantId, resolvedSpaceId, userId,
    isWizardMode, wizardStep, complexity = 'medium', isEscalationRound = false,
    tenantAiConfig, availableTools = LEO_TOOLS, resolvedChannel, userRoles,
    imageOnlyTurn = false,
  } = opts

  // Same guard as the caller's: once the client is gone, enqueueing throws
  // "Invalid state: Controller is already closed", and that throw used to
  // propagate out of the gateway stream and kill the turn before it persisted
  // anything — the reply vanished instead of merely going unwatched. The SSE
  // frame is a nice-to-have; the saved message is the product.
  let gatewayStreamClosed = false
  const safeEnqueue = (chunk: Uint8Array): void => {
    if (gatewayStreamClosed) return
    try {
      controller.enqueue(chunk)
    } catch {
      gatewayStreamClosed = true
    }
  }

  // Budget/BYOK enforcement (env-gated; OFF by default). When a tenant is over
  // its monthly AI budget AND has its own provider key, serve via that key — the
  // cost falls on the tenant ($0 to platform). Fail-soft: any hiccup falls
  // through to normal credit-aware routing, so LEO never stops answering.
  let smart: Awaited<ReturnType<typeof getSmartModel>> = null
  let billedToTenantKey = false
  let conserve = false
  if (tenantId) {
    try {
      const status = await getTenantAiBudgetStatusCached(payload, tenantId)
      conserve = status.limitCents>0 && status.usedRatio>=0.8 && !userRoles?.includes('super_admin')
      if (status.overBudget && isBudgetEnforcementEnabled()) {
        // Surface the AI-outage/credit signal as a durable escalation so a human
        // sees it (lands in the AI Bus `errors` channel + any connectors). Stable
        // dedupeKey → the sink's cooldown collapses the per-request repeats.
        void dispatchEscalation(payload, {
          tenantId,
          eventType: 'budget_exceeded',
          title: `💳 AI budget exceeded${status.hasOwnKey ? ' — serving via tenant key' : ''}`,
          message: status.hasOwnKey
            ? `Tenant ${tenantId} is over its monthly AI budget. Requests are being served on the tenant's own provider key ($0 to platform) until the budget resets.`
            : `Tenant ${tenantId} is over its monthly AI budget and has NO own provider key. LEO is downshifting to stay within credits — quality may drop until the budget resets or a key is added.`,
          priority: status.hasOwnKey ? 4 : 7,
          dedupeKey: `budget:${tenantId}`,
        }).catch(() => {})

        if (status.hasOwnKey) {
          const byok = await buildByokModel(tenantAiConfig)
          if (byok) {
            smart = { model: byok.model, providerOptions: {}, modelId: byok.modelId, complexity, effectiveComplexity: complexity }
            billedToTenantKey = true
            console.log(`[LEO Stream] 💳 Tenant ${tenantId} over budget → BYOK ${byok.modelId} ($0 to platform)`)
          }
        }
      }
    } catch {
      /* fail-soft — fall through to normal routing */
    }
  }

  // Smart model selection: credit-aware tier + gateway-native fallback chain.
  // The complexity is the escalation rhythm's tier, LIFTED to the floor the
  // operator's stakes demand (a super_admin steering LEO is doing admin/agentic
  // work → strong tier). Credit pressure still downshifts inside getSmartModel.
  if (!smart) {
    let effectiveComplexity = liftComplexity(complexity, complexityFloorForRoles(userRoles))
    // A turn carrying an image is capped at the tier that DEMONSTRABLY answers
    // images. 260812: Tyler posted a photo, the super_admin floor plus a deep-think
    // round lifted the turn to `critical` → gemini-pro-latest, and it returned
    // nothing at all — the placeholder sat in the channel until heal-stalled swept
    // it 17 minutes later. The four photos before it were served by flash-lite and
    // all answered well. A vision answer from the small model beats silence from
    // the big one, and silence is what the big one gives on an image-only turn.
    // ponytail: ceiling is 'medium'; raise it per-model once one is proven on vision.
    if (userImages.length > 0) effectiveComplexity = capComplexity(effectiveComplexity, 'medium')
    if(conserve && !userImages.length && effectiveComplexity==='medium') effectiveComplexity='low'
    smart = await getSmartModel(effectiveComplexity, {
      tenantId,
      userId,
      tags: [
        'leo-stream',
        isWizardMode ? 'wizard' : 'chat',
        ...(isEscalationRound ? ['deep-think'] : []),
        ...(effectiveComplexity !== complexity ? ['steward-floor'] : []),
      ],
    })
  }
  if (!smart) throw new Error('AI Gateway model could not be created')
  const { model, providerOptions: smartProviderOptions, modelId: smartModelId, effectiveComplexity: servedTier } = smart

  // Telemetry: timestamps + the model that actually serves (updated on failover).
  const streamStart = Date.now()
  let ttftMs: number | undefined
  safeEnqueue(encoder.encode(sseEvent('tier', {
    tier: servedTier, model: smartModelId, turnNumber: opts.turnNumber,
    isDeepThink: servedTier === 'critical',
  })))
  let servedModelId = smartModelId
  let servedProviderKind = smart.providerKind
  let failedOver = false

  // On a rate-limit/quota error, mark the CURRENT provider DOWN briefly so the
  // retry's getSmartModel() skips it and advances to the next provider — real
  // failover instead of re-hitting the throttled one (the "429 after 3 attempts"
  // dead-end). 90s TTL: long enough to clear a per-minute cap, short enough to
  // return to the preferred provider quickly.
  const failoverOnRateLimit = (err: unknown) => {
    // Mark the throttled provider DOWN — INCLUDING the metered gateway. A gateway
    // 429/quota means its internal chain is exhausted too, so the retry must
    // advance to a DIRECT provider (OpenRouter, the "LEO must not go dark" net)
    // rather than re-picking the gateway and dead-ending ("429 after 3 attempts").
    // 90s TTL returns to the preferred provider quickly once the cap clears.
    if (servedProviderKind && isFatalProviderError(err)) {
      markProviderDown(servedProviderKind, `leo-stream: ${err instanceof Error ? err.message.slice(0, 80) : '429'}`, 90_000)
    }
  }

  // Small/free providers (Groq free tier, local 8GB) can't fit LEO's full tool
  // payload in their token budget — subset to the core toolset so the request
  // stays under their limit (e.g. Groq free = 8000 TPM).
  let effectiveTools = selectToolsForModel(availableTools, smartModelId)

  // Context subsetting for the cloud gateway (Gemini): the full ~159-tool schema
  // (~30-34k tokens) is re-sent EVERY turn AND every agentic round with NO prompt
  // caching on the OpenAI-compat shim — the dominant latency/cost. Send CORE + the
  // tools relevant to THIS message (image turns also unlock media/inventory tools).
  // Kill-switch: LEO_TOOL_SUBSET=off. Escalation/deep-think rounds keep the full set.
  if (process.env.LEO_TOOL_SUBSET !== 'off' && !isEscalationRound) {
    const before = effectiveTools.length
    const imgHint = userImages.length > 0 ? ' photo image picture inventory media count shelf' : ''
    effectiveTools = selectToolsForContext(effectiveTools, `${userMessage}${imgHint}`, { cap: 40 })
    if (effectiveTools.length < before) {
      console.log(`[leo-stream] tool subset ${before}→${effectiveTools.length} (model=${smartModelId})`)
    }
  }

  // An image with NO typed text means "look at this" — never "make me one".
  // Ken uploaded a Kessela banner with an empty message; the imgHint above pulled
  // the *generation* tools in on the word "image", and a small model with nothing
  // else to go on resumed an image-generation request from earlier in the channel,
  // announced it was painting a "Peter F. Hamilton cosmic vista", and failed.
  // Removing the option beats instructing against it — a prompt can be reasoned
  // past, an absent tool cannot. Type a request and generation is back on the table.
  if (imageOnlyTurn) {
    const GENERATIVE = new Set(['generate_image', 'generate_theme_aware_image'])
    const kept = effectiveTools.filter((t) => !GENERATIVE.has((t as { name: string }).name))
    if (kept.length < effectiveTools.length) {
      console.log(`[leo-stream] image-only turn — dropped generation tools`)
      effectiveTools = kept
    }
  }

  // Convert history to AI SDK format
  const messages: ModelMessage[] = historyMessages.map((m) => ({
    role: m.role as 'user' | 'assistant',
    content: typeof m.content === 'string' ? m.content : '',
  }))

  // Prevent "split-brain" echo: the user message was already saved to DB
  // before calling /api/leo/stream, so fetchConversationHistory() already
  // includes it. Only append the current message if it ISN'T already the
  // last entry in history (handles both race-condition and no-history cases).
  const lastHistoryMsg = messages[messages.length - 1]
  // Robust to assembleHistoryTurns' "Name: " attribution prefix — a raw === check
  // missed it in multi-user channels and doubled the turn (PlasmaPlasma).
  const alreadyInHistory =
    lastHistoryMsg?.role === 'user' &&
    turnEchoesUserMessage(lastHistoryMsg.content, userMessage)

  // Resolve each attached image to a DOWNSCALED variant (Payload's 1440w `hero`,
  // else `card`) before handing it to the vision model. Full-res 8K stills (20-40MB)
  // make the provider silently drop the image and return an empty 200 — which the
  // empty-response handler then reports as the misleading "I couldn't read that
  // image". Sending the small variant is the reliable fix for every upload path.
  const visionImageParts: Array<{ type: 'image'; image: URL | Uint8Array; mediaType?: string }> = []
  // Non-image attachments (video, PDFs riding the image path) must NEVER become
  // provider file parts — Gemini's OpenAI-compat surface hard-errors the whole
  // stream with "'file part media type video/mp4' functionality not supported".
  // They're acknowledged in TEXT instead so LEO can respond about them.
  const nonImageAttachments: string[] = []
  if (userImages.length > 0) {
    const serverUrl = process.env.NEXT_PUBLIC_SERVER_URL || process.env.PAYLOAD_PUBLIC_SERVER_URL || 'http://localhost:3000'
    const abs = (u: string) => (u.startsWith('/') ? `${serverUrl}${u}` : u)
    for (const img of userImages) {
      let url = img.url
      let mediaType: string | undefined
      let filename: string | undefined
      if (img.mediaId != null) {
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const doc = (await payload.findByID({ collection: 'media', id: img.mediaId as any, depth: 0, overrideAccess: true })) as any
          const sizes = doc?.sizes || {}
          const variant: string | undefined = sizes?.hero?.url || sizes?.card?.url
          if (variant) url = variant
          mediaType = typeof doc?.mimeType === 'string' ? doc.mimeType : undefined
          filename = typeof doc?.filename === 'string' ? doc.filename : undefined
        } catch {
          /* variant lookup failed — fall back to the original url */
        }
      }
      if (mediaType && !mediaType.startsWith('image/')) {
        nonImageAttachments.push(filename || `attachment (${mediaType})`)
        continue
      }
      // Fetch the image bytes server-side and pass them INLINE, rather than handing
      // the provider a URL to fetch itself. Passing a URL broke when the platform
      // host began 307-redirecting media (apex → www, content-type text/plain): the
      // provider's own fetch dropped the image and returned an empty "other"
      // completion, surfaced as the misleading "I couldn't read that image". A
      // server-side fetch FOLLOWS the redirect and inlines the bytes, so the model
      // never fetches anything. Falls back to the URL if the download fails, so it
      // is never worse than before.
      const absUrl = abs(url)
      try {
        const res = await fetch(absUrl, { redirect: 'follow' })
        const ct = res.headers.get('content-type') || ''
        if (res.ok && ct.startsWith('image/')) {
          const bytes = new Uint8Array(await res.arrayBuffer())
          visionImageParts.push({ type: 'image', image: bytes, mediaType: mediaType || ct })
          continue
        }
      } catch {
        /* download failed — fall through to the URL form below */
      }
      // URL fallback ONLY when we couldn't determine the type — a KNOWN non-image
      // content-type from the probe above must not be smuggled in as an image URL.
      try {
        const probedCt = await fetch(absUrl, { method: 'HEAD', redirect: 'follow' })
          .then((r) => r.headers.get('content-type') || '')
          .catch(() => '')
        if (probedCt && !probedCt.startsWith('image/')) {
          nonImageAttachments.push(filename || `attachment (${probedCt})`)
        } else {
          visionImageParts.push({ type: 'image', image: new URL(absUrl) })
        }
      } catch {
        /* skip a malformed url rather than throw the whole turn */
      }
    }
  }

  // Surface skipped non-image files in TEXT so LEO acknowledges them instead of
  // the stream dying on an unsupported provider part.
  const attachmentNote = nonImageAttachments.length
    ? `

[The user also attached file(s) you cannot view directly: ${nonImageAttachments.join(', ')}. Acknowledge receipt naturally — the upload itself succeeded.]`
    : ''
  // Tell the model the media IDs of what was attached — tools like
  // add_gallery_to_page / analyze_image / create_post_from_media take mediaIds,
  // and without this the model called them with empty args (the ids existed only
  // in the pipeline, never in the model's context). Root cause of "LEO couldn't
  // read that image" masking a tool-arg error (260722).
  const attachedIds = userImages.map((i) => i.mediaId).filter((id) => id != null)
  const mediaIdNote = attachedIds.length
    ? `

[Attached media IDs (already uploaded to this tenant's library): ${attachedIds.join(', ')}. Use these IDs directly in media tools (imageIds/mediaId) — do not re-upload.]`
    : ''
  const outgoingText = `${userMessage}${attachmentNote}${mediaIdNote}`

  if (!alreadyInHistory) {
    // Build user message (with images if present)
    if (userImages.length > 0) {
      messages.push({ role: 'user', content: [{ type: 'text', text: outgoingText }, ...visionImageParts] })
    } else {
      messages.push({ role: 'user', content: outgoingText })
    }
  } else if (userImages.length > 0) {
    // History has the text but not the images — replace the last entry
    // with a multimodal message so the LLM can see both text and images.
    messages[messages.length - 1] = { role: 'user', content: [{ type: 'text', text: outgoingText }, ...visionImageParts] }
  }

  // Per-turn tool-chain audit trail — every executeToolCall records a step.
  const toolTrace = new ExecutionTrace('leo-toolchain')

  // Convert tools with execute functions bound to Payload context
  const toolCtx: ToolExecutorContext = {
    merchantRequested:asksForCosts(userMessage),
    payload,
    tenantId,
    spaceId: resolvedSpaceId,
    userId,
    channelSlug: resolvedChannel,
    roles: userRoles,
    tenantAiConfig,
    trace: toolTrace,
  }
  const tools = convertToolsForAISDK(effectiveTools, guardTurn(executeToolCall), toolCtx)

  // Track tool calls for wizard step advancement and image extraction
  const allToolNames: string[] = []
  const allToolResults: string[] = []

  const result = streamText({
    model,
    system: systemPrompt,
    messages,
    tools,
    stopWhen: stepCountIs(MAX_TOOL_ROUNDS),
    maxOutputTokens: MAX_RESPONSE_TOKENS,
    providerOptions: smartProviderOptions,
    onStepFinish: (step) => {
      // Track tool names for wizard advancement
      if (step.toolCalls) {
        for (const tc of step.toolCalls) {
          allToolNames.push((tc as any).toolName)
        }
      }
      // Track tool results for image URL extraction + error monitoring
      if (step.toolResults) {
        for (const tr of step.toolResults) {
          const output = (tr as any).output
          const toolName = (tr as any).toolName || 'unknown'
          if (typeof output === 'string') {
            allToolResults.push(output)
            // Log tool execution errors for observability (they don't throw but
            // return error strings). Into the real error log, not just stdout —
            // a turn that dies after repeated tool failures must be diagnosable
            // from application-logs, not only Vercel runtime logs (260704: a
            // stringified `where` bricked a gallery request invisibly). The
            // logError flood-guard dedups a tool failing in a retry loop.
            if (output.startsWith('Error') || output.startsWith('Input validation failed')) {
              console.warn(`[LEO Stream] Tool ${toolName} returned error:`, output.slice(0, 200))
              logError({
                level: 'warning',
                source: 'leo-stream.tool',
                message: `LEO tool ${toolName} returned an error`,
                details: output.slice(0, 1000),
                tenantId: tenantId ? String(tenantId) : undefined,
              }).catch(() => {})
            }
          }
        }
      }
    },
  })

  // Stream text deltas to SSE — capture fullText even on partial failure
  let fullText = ''
  let streamHadError = false
  let streamErrorDetail: string | undefined
  const streamedImageUrls = new Set<string>()
  try {
    for await (const part of result.fullStream) {
      if (part.type === 'text-delta') {
        if (ttftMs === undefined) ttftMs = Date.now() - streamStart
        fullText += part.text
        safeEnqueue(encoder.encode(sseEvent('delta', { text: part.text })))
      } else if (part.type === 'tool-call') {
        safeEnqueue(
          encoder.encode(sseEvent('tool_call', { name: part.toolName, status: 'calling' })),
        )
      } else if (part.type === 'tool-result') {
        safeEnqueue(
          encoder.encode(sseEvent('tool_call', { name: part.toolName, status: 'executed' })),
        )
        // Stream newly generated/returned images into chat immediately when tool completes
        const rawOut =
          (part as { output?: unknown; result?: unknown }).output ??
          (part as { result?: unknown }).result
        const outText = typeof rawOut === 'string' ? rawOut : JSON.stringify(rawOut ?? '')
        const freshImages = extractImageUrlsFromText([outText]).filter(
          (img) => !streamedImageUrls.has(img.url),
        )
        if (freshImages.length > 0) {
          for (const img of freshImages) streamedImageUrls.add(img.url)
          safeEnqueue(encoder.encode(sseEvent('images', { images: freshImages })))
        }
      } else if (part.type === 'error') {
        const errDetail = (part as any).error
        console.error('[LEO Stream] AI SDK stream error part:', errDetail)
        streamHadError = true
        streamErrorDetail =
          errDetail instanceof Error
            ? errDetail.message
            : typeof errDetail === 'string'
              ? errDetail
              : (errDetail?.message ?? JSON.stringify(errDetail)?.slice(0, 400) ?? 'stream error')
        // Notify client so they can display a meaningful error
        safeEnqueue(
          encoder.encode(
            sseEvent('error', {
              message: streamErrorDetail || 'An error occurred during processing',
            }),
          ),
        )
      }
    }
  } catch (streamErr) {
    console.error('[LEO Stream] Gateway stream interrupted:', streamErr instanceof Error ? streamErr.message : streamErr)
    streamHadError = true
    streamErrorDetail = streamErr instanceof Error ? streamErr.message : String(streamErr)
    if (fullText.trim()) {
      // Return partial text instead of losing it — but notify client of the interruption
      safeEnqueue(
        encoder.encode(sseEvent('error', { message: 'Stream interrupted — partial response returned' })),
      )
      return { text: fullText, hadStreamError: true, errorMessage: streamErrorDetail }
    }
    // Mark the throttled provider DOWN so the retry advances to the NEXT one.
    failoverOnRateLimit(streamErr)
    // Retry with high-tier model if primary stream produced no output
    const retrySmart = await getSmartModel('high', {
      tenantId,
      userId,
      tags: ['leo-stream', 'retry'],
    })
    if (retrySmart) {
      servedProviderKind = retrySmart.providerKind
      console.warn(`[LEO Stream] Retrying with ${retrySmart.modelId} (was ${servedModelId})`)
      safeEnqueue(encoder.encode(sseEvent('delta', { text: '' })))
      const retryResult = streamText({
        model: retrySmart.model,
        system: systemPrompt,
        messages,
        tools,
        stopWhen: stepCountIs(MAX_TOOL_ROUNDS),
        maxOutputTokens: MAX_RESPONSE_TOKENS,
        providerOptions: retrySmart.providerOptions,
      })
      for await (const part of retryResult.fullStream) {
        if (part.type === 'text-delta') {
          fullText += part.text
          safeEnqueue(encoder.encode(sseEvent('delta', { text: part.text })))
        }
      }
      if (fullText.trim()) return { text: fullText, hadStreamError: true, errorMessage: streamErrorDetail }
    }
    throw streamErr
  }

  // An error PART (not a thrown error) that produced no text — e.g. Groq's
  // "request too large for model" — never reached the catch's retry above. Retry
  // once on the high tier (which routes to the gateway / a larger model, not the
  // small/free provider) so a provider-side limit recovers instead of dead-ending.
  if (streamHadError && !fullText.trim()) {
    try {
      // A 429/quota error part → mark the provider DOWN so the retry advances.
      failoverOnRateLimit(streamErrorDetail)
      const retrySmart = await getSmartModel('high', { tenantId, userId, tags: ['leo-stream', 'retry-errpart'] })
      if (retrySmart) {
        servedProviderKind = retrySmart.providerKind
        console.warn(`[LEO Stream] Error part with no text — retrying with ${retrySmart.modelId} (was ${servedModelId})`)
        safeEnqueue(encoder.encode(sseEvent('delta', { text: '' })))
        const retryResult = streamText({
          model: retrySmart.model,
          system: systemPrompt,
          messages,
          tools,
          stopWhen: stepCountIs(MAX_TOOL_ROUNDS),
          maxOutputTokens: MAX_RESPONSE_TOKENS,
          providerOptions: retrySmart.providerOptions,
        })
        for await (const part of retryResult.fullStream) {
          if (part.type === 'text-delta') {
            fullText += part.text
            safeEnqueue(encoder.encode(sseEvent('delta', { text: part.text })))
          }
        }
        if (fullText.trim()) {
          streamHadError = false // recovered on the larger model
          failedOver = true
          servedModelId = retrySmart.modelId
        }
      }
    } catch (retryErr) {
      console.error('[LEO Stream] High-tier retry failed:', retryErr instanceof Error ? retryErr.message : retryErr)
    }
  }

  // Wizard step advancement
  if (isWizardMode && tenantId && allToolNames.length > 0) {
    await advanceWizardStep(payload, tenantId, wizardStep, allToolNames)
  }

  // Extract any remaining image URLs from tool results that weren't streamed mid-turn
  const validImageUrls = extractImageUrlsFromText(allToolResults)
  const unemittedImages = validImageUrls.filter((img) => !streamedImageUrls.has(img.url))
  if (unemittedImages.length > 0) {
    safeEnqueue(
      encoder.encode(sseEvent('images', { images: unemittedImages })),
    )
  }

  // Completion guard: if LEO executed tools (e.g. generate_image / update_page) and hit
  // MAX_TOOL_ROUNDS or terminated without writing a closing summary, stream a concise
  // completion note so the chat bubble never stalls or ends blank.
  if (!fullText.trim() && allToolNames.length > 0) {
    const uniqueTools = [...new Set(allToolNames)].join(', ')
    const imgNote =
      validImageUrls.length > 0
        ? ` Generated ${validImageUrls.length} image${validImageUrls.length === 1 ? '' : 's'} — preview shown above.`
        : ''
    const completionFallback = `Done — completed action (${uniqueTools}).${imgNote}`
    fullText = completionFallback
    safeEnqueue(encoder.encode(sseEvent('delta', { text: completionFallback })))
  }

  // Visual echo — surfaces a content mutation changed, for the client to snapshot.
  const affectedUrls = extractAffectedUrls(allToolResults)
  if (affectedUrls.length > 0) {
    safeEnqueue(encoder.encode(sseEvent('affectedUrl', { urls: affectedUrls })))
  }

  // ── Telemetry (fail-soft) — tokens, finish reason, latency, cost ──────────
  let telemetry: AiResponseTelemetry | undefined
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- usage shape varies by SDK/provider
    const usage = (await result.usage) as any
    const finishReason = (await result.finishReason) as string | undefined
    telemetry = buildResponseTelemetry({
      model: servedModelId,
      tier: servedTier,
      inputTokens: usage?.inputTokens ?? usage?.promptTokens,
      outputTokens: usage?.outputTokens ?? usage?.completionTokens,
      finishReason,
      toolNames: allToolNames,
      latencyMs: Date.now() - streamStart,
      ttftMs,
      failedOver,
    })
  } catch {
    /* telemetry is best-effort — never let it affect the response */
  }

  // Attach the tool-chain breadcrumb to telemetry → flows into Message.metadata
  // (persistence sites spread telemetry). Emit/escalate on failure.
  if (toolTrace.steps.length) {
    telemetry = { ...(telemetry ?? {}), toolChain: toolTrace.toJSON() } as AiResponseTelemetry
    await emitToolChainTrace(toolTrace, tenantId)
  }

  // Media doc ids for images Leo generated this turn — threaded out so the
  // persist block can attach them to the assistant message (→ channel gallery
  // + reuse picker). Best-effort: only entries whose tool result emitted a
  // "Media ID:" token carry a mediaId.
  const generatedMediaIds = validImageUrls
    .map((img) => img.mediaId)
    .filter((id): id is number => typeof id === 'number')

  return { text: fullText, hadStreamError: streamHadError, errorMessage: streamHadError ? streamErrorDetail : undefined, telemetry, billedToTenantKey, generatedMediaIds }
}

/**
 * Emit a finished LEO tool-chain trace. Silent on success (the trace is still
 * persisted to the assistant Message.metadata.toolChain for inspection); on
 * failure it logs through createLogger → ApplicationLogs + AI-Bus errors channel
 * + connector escalation (any medium). Fail-soft — never breaks the response.
 */
async function emitToolChainTrace(trace: ExecutionTrace, tenantId?: number): Promise<void> {
  if (!trace.steps.length || !trace.failed) return
  try {
    const log = createLogger('leo-toolchain', { tenantId })
    await log.error(`tool chain failed at ${trace.failedStep?.name}`, { details: trace.render() })
  } catch {
    /* observability must never break the answer */
  }
}

// ---------------------------------------------------------------------------
// Path 2: Direct Anthropic SDK streaming (fallback)
// ---------------------------------------------------------------------------

async function streamViaAnthropic(opts: {
  controller: ReadableStreamDefaultController
  encoder: TextEncoder
  client: Anthropic
  systemPrompt: string
  historyMessages: Anthropic.MessageParam[]
  userMessage: string
  userImages: Array<{ url: string; mediaId?: number; alt?: string }>
  payload: import('payload').Payload
  tenantId?: number
  resolvedSpaceId?: number
  userId?: number
  isWizardMode: boolean
  wizardStep: number
  tenantSlug: string
  /** Sprint 44: Per-tenant AI config for multi-provider routing */
  tenantAiConfig?: Record<string, unknown>
  /** Role-filtered tool subset (defaults to the full registry). */
  availableTools?: typeof LEO_TOOLS
  /** The channel LEO is answering in — threaded into the tool context. */
  resolvedChannel?: string
  /** Acting user's roles — threaded into the tool context for privileged-tool gates. */
  userRoles?: string[]
}): Promise<{ fullText: string; generatedMediaIds?: number[] }> {
  const {
    controller, encoder, client, systemPrompt, historyMessages, userMessage,
    userImages, payload, tenantId, resolvedSpaceId, userId,
    isWizardMode, wizardStep, tenantAiConfig, availableTools = LEO_TOOLS, resolvedChannel, userRoles,
  } = opts

  // Third and last stream writer needing the guard — see streamViaGateway. A
  // closed controller must degrade to "nobody is watching", never to "the turn
  // dies before it saves".
  let anthropicStreamClosed = false
  const safeEnqueue = (chunk: Uint8Array): void => {
    if (anthropicStreamClosed) return
    try {
      controller.enqueue(chunk)
    } catch {
      anthropicStreamClosed = true
    }
  }

  // Build user content (with images if present)
  const userContent: Anthropic.ContentBlockParam[] = [
    { type: 'text', text: userMessage },
  ]
  if (userImages.length > 0) {
    const serverUrl = process.env.NEXT_PUBLIC_SERVER_URL || process.env.PAYLOAD_PUBLIC_SERVER_URL || 'http://localhost:3000'
    for (const img of userImages) {
      let imageUrl = img.url
      if (imageUrl.startsWith('/')) {
        imageUrl = `${serverUrl}${imageUrl}`
      }
      userContent.push({
        type: 'image',
        source: { type: 'url', url: imageUrl },
      } as Anthropic.ContentBlockParam)
    }
  }

  // Prevent "split-brain" echo: the user message was already saved to DB
  // before calling /api/leo/stream, so fetchConversationHistory() already
  // includes it. Only append the current message if it ISN'T already the
  // last entry in history.
  const lastMsg = historyMessages[historyMessages.length - 1]
  // Robust to assembleHistoryTurns' "Name: " attribution prefix (see other guard).
  const msgAlreadyInHistory =
    lastMsg?.role === 'user' &&
    turnEchoesUserMessage(lastMsg.content, userMessage)

  let messages: Anthropic.MessageParam[]
  if (msgAlreadyInHistory && userImages.length > 0) {
    // History has text but not images — replace last entry with multimodal version
    messages = [
      ...historyMessages.slice(0, -1),
      { role: 'user' as const, content: userContent },
    ]
  } else if (msgAlreadyInHistory) {
    // Already in history, no images — use history as-is
    messages = [...historyMessages]
  } else {
    // Not in history (race condition / first message) — append it
    messages = [
      ...historyMessages,
      { role: 'user' as const, content: userImages.length > 0 ? userContent : userMessage },
    ]
  }

  let fullText = ''
  let round = 0
  // Within-request guard: count failures per tool so we stop re-calling one that
  // keeps failing this session (persists across rounds).
  const toolFailCounts = new Map<string, number>()
  // Per-turn tool-chain audit trail — accumulates across all rounds of this turn.
  const toolTrace = new ExecutionTrace('leo-toolchain')

  const runTurnTool=guardTurn(executeToolCall)
  while (round < MAX_TOOL_ROUNDS) {
    round++

    const response = await client.messages.create({
      model: LLM_MODEL,
      max_tokens: MAX_RESPONSE_TOKENS,
      system: systemPrompt,
      messages,
      ...(availableTools.length > 0 ? { tools: availableTools } : {}),
      stream: true,
    })

    let currentToolUseId = ''
    let currentToolName = ''
    let currentToolInputJson = ''
    const toolUseBlocks: Array<{ id: string; name: string; input: Record<string, unknown> }> = []
    let stopReason: string | null = null

    for await (const event of response) {
      if (event.type === 'content_block_start') {
        if (event.content_block.type === 'tool_use') {
          currentToolUseId = event.content_block.id
          currentToolName = event.content_block.name
          currentToolInputJson = ''
          safeEnqueue(
            encoder.encode(sseEvent('tool_call', { name: currentToolName, status: 'calling' })),
          )
        }
      } else if (event.type === 'content_block_delta') {
        if (event.delta.type === 'text_delta') {
          const chunk = event.delta.text
          fullText += chunk
          safeEnqueue(encoder.encode(sseEvent('delta', { text: chunk })))
        } else if (event.delta.type === 'input_json_delta') {
          currentToolInputJson += event.delta.partial_json
        }
      } else if (event.type === 'content_block_stop') {
        if (currentToolUseId && currentToolName) {
          let toolInput: Record<string, unknown> = {}
          try {
            toolInput = currentToolInputJson ? JSON.parse(currentToolInputJson) : {}
          } catch {
            toolInput = {}
          }
          toolUseBlocks.push({ id: currentToolUseId, name: currentToolName, input: toolInput })
          currentToolUseId = ''
          currentToolName = ''
          currentToolInputJson = ''
        }
      } else if (event.type === 'message_delta') {
        stopReason = event.delta.stop_reason
      }
    }

    if (stopReason === 'tool_use' && toolUseBlocks.length > 0) {
      const assistantContent: Anthropic.ContentBlockParam[] = []
      if (fullText) {
        assistantContent.push({ type: 'text', text: fullText })
      }
      for (const tool of toolUseBlocks) {
        assistantContent.push({
          type: 'tool_use',
          id: tool.id,
          name: tool.name,
          input: tool.input,
        })
      }
      messages.push({ role: 'assistant' as const, content: assistantContent })

      const toolResults: Anthropic.ToolResultBlockParam[] = []
      const toolCtx: ToolExecutorContext = {
    merchantRequested:asksForCosts(userMessage),
        payload,
        tenantId,
        spaceId: resolvedSpaceId,
        userId,
        channelSlug: resolvedChannel,
        roles: userRoles,
        tenantAiConfig,
        trace: toolTrace,
      }

      // Execute one tool, writing its result into a fixed index so order is
      // preserved regardless of whether we ran sequentially or concurrently.
      const orderedResults: Anthropic.ToolResultBlockParam[] = new Array(toolUseBlocks.length)
      const runTool = async (tool: { id: string; name: string; input: Record<string, unknown> }, idx: number) => {
        safeEnqueue(
          encoder.encode(sseEvent('tool_call', { name: tool.name, status: 'executing' })),
        )
        // Stop hammering a tool that already failed repeatedly this request.
        if ((toolFailCounts.get(tool.name) ?? 0) >= TOOL_FAIL_LIMIT) {
          orderedResults[idx] = {
            type: 'tool_result',
            tool_use_id: tool.id,
            content: `The ${tool.name} tool failed repeatedly this session and was skipped. Continue without it.`,
            is_error: true,
          }
          return
        }
        let result: string
        try {
          result = await runTurnTool(tool.name, tool.input, toolCtx)
          if (result.startsWith('Error') || result.startsWith('Input validation failed') || result.startsWith('Tool execution failed')) {
            toolFailCounts.set(tool.name, (toolFailCounts.get(tool.name) ?? 0) + 1)
          }
        } catch (toolErr) {
          console.error(`[LEO Stream] Tool ${tool.name} failed:`, toolErr)
          toolFailCounts.set(tool.name, (toolFailCounts.get(tool.name) ?? 0) + 1)
          result = `Tool execution failed: ${toolErr instanceof Error ? toolErr.message : 'Unknown error'}. I'll try to help without this tool.`
        }
        orderedResults[idx] = { type: 'tool_result', tool_use_id: tool.id, content: result }
      }

      // Pure-read rounds run concurrently; any side-effecting tool → sequential.
      if (allReadOnly(toolUseBlocks.map((t) => t.name))) {
        await Promise.all(toolUseBlocks.map((tool, idx) => runTool(tool, idx)))
      } else {
        for (let idx = 0; idx < toolUseBlocks.length; idx++) {
          await runTool(toolUseBlocks[idx], idx)
        }
      }
      toolResults.push(...orderedResults)

      messages.push({ role: 'user' as const, content: toolResults })

      // Wizard step advancement
      if (isWizardMode && tenantId) {
        const completedTools = toolUseBlocks.map((t) => t.name)
        await advanceWizardStep(payload, tenantId, wizardStep, completedTools)
      }

      fullText = ''
      continue
    }

    break
  }

  // Extract image URLs from tool results
  const validImageUrls = extractImageUrls(messages)
  if (validImageUrls.length > 0) {
    safeEnqueue(
      encoder.encode(sseEvent('images', { images: validImageUrls })),
    )
  }

  // Visual echo — surfaces a content mutation changed, for the client to snapshot.
  const affectedUrls = extractAffectedUrls(collectToolResultTexts(messages))
  if (affectedUrls.length > 0) {
    safeEnqueue(encoder.encode(sseEvent('affectedUrl', { urls: affectedUrls })))
  }

  await emitToolChainTrace(toolTrace, tenantId)
  const generatedMediaIds = validImageUrls
    .map((img) => img.mediaId)
    .filter((id): id is number => typeof id === 'number')
  return { fullText, generatedMediaIds }
}
