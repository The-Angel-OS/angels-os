/**
 * Angel OS Arcade — Match-3 Leaderboard & Progress API (Zero DB Migrations)
 *
 *   GET  /api/game-ops/match3?scope=portal|space:<id>&mode=daily|levels|endless
 *   POST /api/game-ops/match3/score
 *
 * Persisted in `SettingService` under `{ entityName: 'Match3Arcade', entityId: scope }`.
 */
import type { PayloadHandler, PayloadRequest } from 'payload'

import { getSetting, setSetting } from '@/services/SettingService'
import { resolveTenantFromHeaders } from '@/utilities/resolveTenantFromHeaders'

export interface LeaderboardEntry {
  userId: string
  playerName: string
  score: number
  level: number
  mode: string
  seedLabel: string
  updatedAt: string
}

interface StoredBoard {
  entries: LeaderboardEntry[]
}

function safeScope(raw: string | null | undefined, tenantId: number | string): string {
  const s = (raw || '').trim()
  if (s.startsWith('space:') && /^space:[a-zA-Z0-9_-]{1,32}$/.test(s)) {
    return `t${tenantId}:${s}`
  }
  return `t${tenantId}:portal`
}

function safeMode(raw: string | null | undefined): 'daily' | 'levels' | 'endless' {
  if (raw === 'daily' || raw === 'endless') return raw
  return 'levels'
}

function boardKey(mode: string, dateKey?: string): string {
  if (mode === 'daily') {
    const day = dateKey && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)
      ? dateKey
      : new Date().toISOString().slice(0, 10)
    return `lb:daily:${day}`
  }
  return `lb:${mode}`
}

function parseBoard(raw: string | undefined): LeaderboardEntry[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw) as StoredBoard
    return Array.isArray(parsed.entries) ? parsed.entries : []
  } catch {
    return []
  }
}

export const match3GetHandler: PayloadHandler = async (req: PayloadRequest) => {
  const { tenantId } = await resolveTenantFromHeaders()
  const tid = tenantId ?? 1
  const url = new URL(req.url || 'http://localhost/api/game-ops/match3')
  const scope = safeScope(url.searchParams.get('scope'), tid)
  const mode = safeMode(url.searchParams.get('mode'))
  const dateKey = url.searchParams.get('date') || undefined

  const rawLb = await getSetting(
    req.payload,
    { entityName: 'Match3Arcade', entityId: scope },
    boardKey(mode, dateKey),
  )
  const entries = parseBoard(rawLb)

  let highestLevel = 1
  if (req.user?.id) {
    const rawProg = await getSetting(
      req.payload,
      { entityName: 'Match3Arcade', entityId: `t${tid}:progress` },
      `user:${req.user.id}`,
    )
    if (rawProg) {
      try {
        const parsed = JSON.parse(rawProg) as { highestLevel?: number }
        if (typeof parsed.highestLevel === 'number' && parsed.highestLevel >= 1) {
          highestLevel = Math.floor(parsed.highestLevel)
        }
      } catch {
        // ignore malformed
      }
    }
  }

  return Response.json({
    ok: true,
    scope,
    mode,
    entries,
    highestLevel,
  })
}

export const match3ScorePostHandler: PayloadHandler = async (req: PayloadRequest) => {
  if (!req.user?.id) {
    return Response.json({ message: 'Sign in to save your score to the leaderboard.' }, { status: 401 })
  }

  let body: Record<string, unknown> = {}
  try {
    body = ((await req.json?.()) as Record<string, unknown>) || {}
  } catch {
    return Response.json({ message: 'Invalid JSON body.' }, { status: 400 })
  }

  const { tenantId } = await resolveTenantFromHeaders()
  const tid = tenantId ?? 1
  const scope = safeScope(typeof body.scope === 'string' ? body.scope : undefined, tid)
  const mode = safeMode(typeof body.mode === 'string' ? body.mode : undefined)
  const dateKey = typeof body.dateKey === 'string' ? body.dateKey : undefined

  const score = Math.floor(Number(body.score || 0))
  const level = Math.max(1, Math.min(999, Math.floor(Number(body.level || 1))))
  const unlockedLevel = Math.max(1, Math.min(999, Math.floor(Number(body.unlockedLevel || level))))
  const seedLabel = typeof body.seedLabel === 'string' ? body.seedLabel.slice(0, 12) : 'FAIR'

  if (!Number.isFinite(score) || score < 0 || score > 50_000_000) {
    return Response.json({ message: 'Invalid score value.' }, { status: 400 })
  }

  const user = req.user as { id: number | string; name?: string; email?: string }
  const playerName = (user.name || user.email?.split('@')[0] || 'Player').slice(0, 40)
  const userId = String(user.id)

  const key = boardKey(mode, dateKey)
  const rawLb = await getSetting(
    req.payload,
    { entityName: 'Match3Arcade', entityId: scope },
    key,
  )
  const current = parseBoard(rawLb)
  const prevTop = current[0]?.score ?? 0

  // Keep each player's personal best on this leaderboard
  const existingIdx = current.findIndex((e) => e.userId === userId)
  const nowIso = new Date().toISOString()
  let updated = [...current]
  if (existingIdx >= 0) {
    if (score > updated[existingIdx]!.score || level > updated[existingIdx]!.level) {
      updated[existingIdx] = {
        userId,
        playerName,
        score: Math.max(score, updated[existingIdx]!.score),
        level: Math.max(level, updated[existingIdx]!.level),
        mode,
        seedLabel,
        updatedAt: nowIso,
      }
    }
  } else {
    updated.push({
      userId,
      playerName,
      score,
      level,
      mode,
      seedLabel,
      updatedAt: nowIso,
    })
  }

  updated = updated
    .sort((a, b) => b.score - a.score)
    .slice(0, 15)

  await setSetting(
    req.payload,
    { entityName: 'Match3Arcade', entityId: scope, tenantId: tid },
    key,
    JSON.stringify({ entries: updated }),
    { isPrivate: false },
  )

  // Save player's highest unlocked level
  let highestLevel = unlockedLevel
  const rawProg = await getSetting(
    req.payload,
    { entityName: 'Match3Arcade', entityId: `t${tid}:progress` },
    `user:${userId}`,
  )
  if (rawProg) {
    try {
      const parsed = JSON.parse(rawProg) as { highestLevel?: number }
      if (typeof parsed.highestLevel === 'number') {
        highestLevel = Math.max(highestLevel, Math.floor(parsed.highestLevel))
      }
    } catch {
      // ignore
    }
  }
  await setSetting(
    req.payload,
    { entityName: 'Match3Arcade', entityId: `t${tid}:progress`, tenantId: tid },
    `user:${userId}`,
    JSON.stringify({ highestLevel, updatedAt: nowIso }),
    { isPrivate: true },
  )

  return Response.json({
    ok: true,
    entries: updated,
    highestLevel,
    isNewRecord: score > prevTop && score > 0,
  })
}
