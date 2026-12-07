/**
 * Server-side Budget Shield — enforces per-plan Cloudflare R2 storage limits,
 * monthly Gemini Vision auto-routing quotas, a global daily AI Vision circuit-breaker,
 * and Creator-tier gating for the Photoblog Compiler.
 *
 * Zero Postgres schema migrations: monthly/daily counters live in SettingService.
 * Platform `super_admin` / `admin` bypasses all limits cleanly.
 */
import type { Payload } from 'payload'
import { checkRole, ADMIN_ROLES } from '@/access/utilities'
import { getJsonSetting, setJsonSetting } from '@/services/SettingService'
import {
  AI_VISION_MONTHLY_LIMIT,
  MAX_UPLOAD_FILE_BYTES,
  MEDIA_STORAGE_LIMIT_BYTES,
  planOf,
  portalCan,
  type PortalPlan,
} from '@/utilities/portalPlan'

export function isQuotaExemptUser(user: unknown): boolean {
  if (!user) return false
  return checkRole(ADMIN_ROLES, user as Parameters<typeof checkRole>[1])
}

export async function resolveTenantPlan(
  payload: Payload,
  tenantId: number | string | null | undefined,
): Promise<PortalPlan> {
  if (!tenantId) return 'free'
  try {
    const tenant = (await payload.findByID({
      collection: 'tenants',
      id: tenantId,
      depth: 0,
      overrideAccess: true,
    })) as { portalPlan?: string | null } | null
    return planOf(tenant)
  } catch {
    return 'free'
  }
}

export interface StorageQuotaCheck {
  allowed: boolean
  code?: 'FILE_TOO_LARGE' | 'STORAGE_QUOTA_EXCEEDED'
  plan: PortalPlan
  usedBytes: number
  limitBytes: number
  maxFileBytes: number
  error?: string
}

export async function checkMediaStorageQuota(
  payload: Payload,
  opts: { tenantId: number | string | null | undefined; user: unknown; incomingBytes: number },
): Promise<StorageQuotaCheck> {
  const plan = await resolveTenantPlan(payload, opts.tenantId)
  const limitBytes = MEDIA_STORAGE_LIMIT_BYTES[plan]
  const maxFileBytes = MAX_UPLOAD_FILE_BYTES[plan]

  if (isQuotaExemptUser(opts.user) || !Number.isFinite(limitBytes)) {
    return { allowed: true, plan, usedBytes: 0, limitBytes, maxFileBytes }
  }

  if (opts.incomingBytes > maxFileBytes) {
    const maxMb = Math.round(maxFileBytes / (1024 * 1024))
    return {
      allowed: false,
      code: 'FILE_TOO_LARGE',
      plan,
      usedBytes: 0,
      limitBytes,
      maxFileBytes,
      error: `File exceeds the ${maxMb} MB single-file limit on the ${plan} plan.`,
    }
  }

  let usedBytes = 0
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pool = (payload.db as any)?.pool
    if (pool?.query && opts.tenantId) {
      const res = await pool.query(
        `SELECT COALESCE(SUM(filesize), 0)::bigint AS used_bytes FROM media WHERE tenant_id = $1`,
        [Number(opts.tenantId)],
      )
      usedBytes = Number(res?.rows?.[0]?.used_bytes || 0)
    }
  } catch {
    // Fail-open on transient DB aggregate error rather than breaking uploads
    return { allowed: true, plan, usedBytes: 0, limitBytes, maxFileBytes }
  }

  if (usedBytes + opts.incomingBytes > limitBytes) {
    const limitMb = Math.round(limitBytes / (1024 * 1024))
    const usedMb = (usedBytes / (1024 * 1024)).toFixed(1)
    return {
      allowed: false,
      code: 'STORAGE_QUOTA_EXCEEDED',
      plan,
      usedBytes,
      limitBytes,
      maxFileBytes,
      error: `Portal media storage limit reached (${usedMb} MB / ${limitMb} MB on ${plan} plan). Upgrade your portal plan for up to 5–100 GB storage.`,
    }
  }

  return { allowed: true, plan, usedBytes, limitBytes, maxFileBytes }
}

export interface AiVisionQuotaResult {
  allowed: boolean
  code?: 'AI_VISION_QUOTA_EXCEEDED' | 'GLOBAL_DAILY_CAP_REACHED'
  plan: PortalPlan
  used: number
  limit: number
  remaining: number
  error?: string
}

function monthKey(): string {
  const d = new Date()
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

function dayKey(): string {
  const d = new Date()
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

/**
 * Check & consume 1 Gemini Vision auto-route credit for a portal (plus global daily safety cap).
 */
export async function consumeAiVisionQuota(
  payload: Payload,
  opts: { tenantId: number | string; user: unknown },
): Promise<AiVisionQuotaResult> {
  const plan = await resolveTenantPlan(payload, opts.tenantId)
  const limit = AI_VISION_MONTHLY_LIMIT[plan]
  const exempt = isQuotaExemptUser(opts.user) || !Number.isFinite(limit)

  const mKey = `vision-${monthKey()}`
  const dKey = `vision-day-${dayKey()}`
  const globalCap = Math.max(50, Number(process.env.AI_VISION_GLOBAL_DAILY_CAP || 1000))

  const [tenantUsage, globalUsage] = await Promise.all([
    getJsonSetting<{ count: number }>(
      payload,
      { entityName: 'MediaUsage', entityId: 'vision', tenantId: Number(opts.tenantId) },
      mKey,
    ).catch(() => null),
    getJsonSetting<{ count: number }>(
      payload,
      { entityName: 'MediaUsage', entityId: 'global' },
      dKey,
    ).catch(() => null),
  ])

  const used = Number(tenantUsage?.count || 0)
  const globalUsed = Number(globalUsage?.count || 0)

  if (!exempt && globalUsed >= globalCap) {
    return {
      allowed: false,
      code: 'GLOBAL_DAILY_CAP_REACHED',
      plan,
      used,
      limit,
      remaining: Math.max(0, limit - used),
      error: 'Daily platform AI Vision budget reached — photo saved without AI classification.',
    }
  }

  if (!exempt && used >= limit) {
    return {
      allowed: false,
      code: 'AI_VISION_QUOTA_EXCEEDED',
      plan,
      used,
      limit,
      remaining: 0,
      error: `Monthly AI receipt/photo scan limit reached (${used}/${limit} on ${plan} plan). Upgrade to Creator ($10/mo) for 300 scans/month.`,
    }
  }

  // Record usage (best-effort)
  await Promise.all([
    setJsonSetting(
      payload,
      { entityName: 'MediaUsage', entityId: 'vision', tenantId: Number(opts.tenantId) },
      mKey,
      { count: used + 1, updatedAt: new Date().toISOString() },
      { isPrivate: true },
    ).catch(() => {}),
    setJsonSetting(
      payload,
      { entityName: 'MediaUsage', entityId: 'global' },
      dKey,
      { count: globalUsed + 1, updatedAt: new Date().toISOString() },
      { isPrivate: true },
    ).catch(() => {}),
  ])

  const nextUsed = used + 1
  return {
    allowed: true,
    plan,
    used: nextUsed,
    limit: exempt ? 999999 : limit,
    remaining: exempt ? 999999 : Math.max(0, limit - nextUsed),
  }
}

export async function checkPhotoblogCapability(
  payload: Payload,
  opts: { tenantId: number | string; user: unknown },
): Promise<{ allowed: boolean; plan: PortalPlan; error?: string }> {
  const plan = await resolveTenantPlan(payload, opts.tenantId)
  if (isQuotaExemptUser(opts.user) || portalCan({ portalPlan: plan }, 'photoblogCompiler')) {
    return { allowed: true, plan }
  }
  return {
    allowed: false,
    plan,
    error: 'The AI Photoblog Compiler requires the Creator plan ($10/mo) or higher.',
  }
}

export interface PortalMediaUsageSnapshot {
  plan: PortalPlan
  exempt: boolean
  storage: {
    usedBytes: number
    limitBytes: number | null
    maxFileBytes: number
    fileCount: number
  }
  aiVision: {
    used: number
    limit: number | null
    remaining: number | null
    month: string
  }
  photoblogAllowed: boolean
}

export async function getPortalMediaUsage(
  payload: Payload,
  opts: { tenantId: number | string; user: unknown },
): Promise<PortalMediaUsageSnapshot> {
  const plan = await resolveTenantPlan(payload, opts.tenantId)
  const exempt = isQuotaExemptUser(opts.user)
  const rawLimitBytes = MEDIA_STORAGE_LIMIT_BYTES[plan]
  const rawVisionLimit = AI_VISION_MONTHLY_LIMIT[plan]
  const m = monthKey()
  const mKey = `vision-${m}`

  let usedBytes = 0
  let fileCount = 0
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const pool = (payload.db as any)?.pool
    if (pool?.query) {
      const res = await pool.query(
        `SELECT COALESCE(SUM(filesize), 0)::bigint AS used_bytes, COUNT(*)::int AS file_count FROM media WHERE tenant_id = $1`,
        [Number(opts.tenantId)],
      )
      usedBytes = Number(res?.rows?.[0]?.used_bytes || 0)
      fileCount = Number(res?.rows?.[0]?.file_count || 0)
    }
  } catch {
    /* non-fatal */
  }

  const visionSetting = await getJsonSetting<{ count: number }>(
    payload,
    { entityName: 'MediaUsage', entityId: 'vision', tenantId: Number(opts.tenantId) },
    mKey,
  ).catch(() => null)
  const visionUsed = Number(visionSetting?.count || 0)

  const limitBytes = exempt || !Number.isFinite(rawLimitBytes) ? null : rawLimitBytes
  const visionLimit = exempt || !Number.isFinite(rawVisionLimit) ? null : rawVisionLimit

  return {
    plan,
    exempt,
    storage: {
      usedBytes,
      limitBytes,
      maxFileBytes: MAX_UPLOAD_FILE_BYTES[plan],
      fileCount,
    },
    aiVision: {
      used: visionUsed,
      limit: visionLimit,
      remaining: visionLimit == null ? null : Math.max(0, visionLimit - visionUsed),
      month: m,
    },
    photoblogAllowed: exempt || portalCan({ portalPlan: plan }, 'photoblogCompiler'),
  }
}
