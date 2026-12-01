'use client'

import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Flame,
  Lightbulb,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react'
import {
  createInitialBoard,
  findHintMove,
  generateLevelConfig,
  type BoardState,
  type Coord,
  type GameMode,
  type LevelObjective,
  type ThemeId,
} from '@/lib/games/gardenscapesEngine'
import { CANVAS_THEMES, Match3Canvas } from '@/components/games/Match3Canvas'

interface LeaderboardRow {
  userId: string
  playerName: string
  score: number
  level: number
  mode: string
  seedLabel: string
  updatedAt: string
}

export interface Match3GameProps {
  spaceId?: string | number | null
  channelSlug?: string | null
  initialTheme?: ThemeId
  initialMode?: GameMode
  title?: string
  /** Optional Spaces chat callback to share a high score / victory in the channel. */
  onShareScore?: (message: string) => void
  compact?: boolean
}

function playTone(
  ctxRef: React.MutableRefObject<AudioContext | null>,
  muted: boolean,
  freq: number,
  duration = 0.12,
  type: OscillatorType = 'sine',
  gainPeak = 0.08,
) {
  if (muted || typeof window === 'undefined') return
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    if (!ctxRef.current) ctxRef.current = new AudioCtx()
    const ctx = ctxRef.current
    if (ctx.state === 'suspended') void ctx.resume()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, ctx.currentTime)
    gain.gain.setValueAtTime(0.001, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(gainPeak, ctx.currentTime + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + duration + 0.02)
  } catch {
    // Ignore audio restrictions
  }
}

export function Match3Game({
  spaceId,
  channelSlug,
  initialTheme = 'garden',
  initialMode = 'levels',
  title = 'Sanctuary Match-3',
  onShareScore,
  compact = false,
}: Match3GameProps) {
  const [mode, setMode] = useState<GameMode>(initialMode)
  const [theme, setTheme] = useState<ThemeId>(initialTheme)
  const [levelNumber, setLevelNumber] = useState<number>(1)
  const [highestLevel, setHighestLevel] = useState<number>(1)
  const [board, setBoard] = useState<BoardState>(() =>
    createInitialBoard(generateLevelConfig(1, initialMode)),
  )
  // Live HUD values tick up smoothly wave-by-wave during cascades!
  const [hudScore, setHudScore] = useState<number>(0)
  const [hudMoves, setHudMoves] = useState<number>(board.movesLeft)
  const [hudCharge, setHudCharge] = useState<number>(0)
  const [hudObjectives, setHudObjectives] = useState<LevelObjective[]>(board.objectives)

  const [hintPair, setHintPair] = useState<[Coord, Coord] | null>(null)
  const [muted, setMuted] = useState<boolean>(false)
  const [showLeaderboard, setShowLeaderboard] = useState<boolean>(false)
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([])
  const [savingScore, setSavingScore] = useState<boolean>(false)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)

  const audioCtxRef = useRef<AudioContext | null>(null)
  const submittedRunRef = useRef<string>('')
  const hydratedRef = useRef<boolean>(false)
  const restoredLocalRef = useRef<boolean>(false)

  const scope = spaceId ? `space:${spaceId}` : 'portal'
  const storageKey = `angel-os:match3:save:v1:${scope}`

  // Restore saved progress & exact mid-game board on mount (client-only to avoid SSR mismatch)
  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const raw = window.localStorage.getItem(storageKey)
      if (raw) {
        const saved = JSON.parse(raw) as {
          mode?: GameMode
          theme?: ThemeId
          levelNumber?: number
          highestLevel?: number
          muted?: boolean
          board?: BoardState
        }
        const validBoard =
          saved.board &&
          Array.isArray(saved.board.grid) &&
          saved.board.grid.length === 9 &&
          saved.board.config &&
          typeof saved.board.movesLeft === 'number'

        if (saved.theme && saved.theme in CANVAS_THEMES) setTheme(saved.theme)
        if (typeof saved.muted === 'boolean') setMuted(saved.muted)
        const savedHighest =
          typeof saved.highestLevel === 'number' && saved.highestLevel >= 1
            ? Math.floor(saved.highestLevel)
            : 1
        setHighestLevel(savedHighest)

        const savedMode: GameMode =
          saved.mode === 'daily' || saved.mode === 'endless' ? saved.mode : 'levels'
        setMode(savedMode)

        const savedLvl =
          typeof saved.levelNumber === 'number' && saved.levelNumber >= 1
            ? Math.floor(saved.levelNumber)
            : savedHighest
        setLevelNumber(savedLvl)

        // If daily mode rolled over to a new calendar day, start today's fresh daily board
        const todaySeed = generateLevelConfig(1, 'daily').seedLabel
        const staleDaily = savedMode === 'daily' && validBoard && saved.board!.config.seedLabel !== todaySeed

        if (validBoard && !staleDaily && saved.board!.status === 'playing') {
          restoredLocalRef.current = true
          setBoard(saved.board!)
          setHudScore(saved.board!.score)
          setHudMoves(saved.board!.movesLeft)
          setHudCharge(saved.board!.rainbowCharge)
          setHudObjectives(saved.board!.objectives)
        } else {
          // Resume at the saved level (or highest unlocked level if prior board finished)
          const targetLvl = savedMode === 'levels' ? Math.max(savedLvl, savedHighest) : 1
          const fresh = createInitialBoard(generateLevelConfig(targetLvl, savedMode))
          restoredLocalRef.current = true
          setLevelNumber(targetLvl)
          setBoard(fresh)
          setHudScore(0)
          setHudMoves(fresh.movesLeft)
          setHudCharge(0)
          setHudObjectives(fresh.objectives)
        }
      }
    } catch {
      // Ignore corrupt localStorage
    } finally {
      hydratedRef.current = true
    }
  }, [storageKey])

  // Auto-save after every move, level change, mode switch, or theme change
  useEffect(() => {
    if (!hydratedRef.current || typeof window === 'undefined') return
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          mode,
          theme,
          levelNumber,
          highestLevel,
          muted,
          board,
          savedAt: new Date().toISOString(),
        }),
      )
    } catch {
      // Ignore storage quota errors
    }
  }, [storageKey, mode, theme, levelNumber, highestLevel, muted, board])

  const fetchLeaderboard = useCallback(
    async (targetMode: GameMode) => {
      try {
        const res = await fetch(
          `/api/game-ops/match3?scope=${encodeURIComponent(scope)}&mode=${encodeURIComponent(targetMode)}`,
          { credentials: 'include' },
        )
        if (!res.ok) return
        const data = await res.json()
        if (Array.isArray(data.entries)) setLeaderboard(data.entries)
        if (typeof data.highestLevel === 'number' && data.highestLevel > 1) {
          const serverHighest = Math.floor(data.highestLevel)
          setHighestLevel((prev) => Math.max(prev, serverHighest))
          // Cross-device resume: if no local mid-game save exists, jump straight to server's highestLevel!
          if (!restoredLocalRef.current && targetMode === 'levels') {
            restoredLocalRef.current = true
            const fresh = createInitialBoard(generateLevelConfig(serverHighest, 'levels'))
            setLevelNumber(serverHighest)
            setBoard(fresh)
            setHudScore(0)
            setHudMoves(fresh.movesLeft)
            setHudCharge(0)
            setHudObjectives(fresh.objectives)
          }
        }
      } catch {
        // Offline-friendly fallback
      }
    },
    [scope],
  )

  useEffect(() => {
    void fetchLeaderboard(mode)
  }, [fetchLeaderboard, mode])

  const startBoard = useCallback((lvl: number, nextMode: GameMode) => {
    const cfg = generateLevelConfig(lvl, nextMode)
    const fresh = createInitialBoard(cfg)
    setBoard(fresh)
    setHudScore(0)
    setHudMoves(fresh.movesLeft)
    setHudCharge(0)
    setHudObjectives(fresh.objectives)
    setHintPair(null)
    setSavedNotice(null)
    submittedRunRef.current = ''
  }, [])

  const handleModeChange = (nextMode: GameMode) => {
    setMode(nextMode)
    const startLvl = nextMode === 'levels' ? highestLevel : 1
    setLevelNumber(startLvl)
    startBoard(startLvl, nextMode)
  }

  const submitScore = useCallback(
    async (finalBoard: BoardState) => {
      if (finalBoard.score <= 0) return
      const runKey = `${finalBoard.config.mode}:${finalBoard.config.levelNumber}:${finalBoard.score}`
      if (submittedRunRef.current === runKey) return
      submittedRunRef.current = runKey
      setSavingScore(true)
      try {
        const nextUnlocked =
          finalBoard.config.mode === 'levels' && finalBoard.status === 'won'
            ? Math.max(highestLevel, finalBoard.config.levelNumber + 1)
            : highestLevel
        const res = await fetch('/api/game-ops/match3/score', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            scope,
            mode: finalBoard.config.mode,
            score: finalBoard.score,
            level: finalBoard.config.levelNumber,
            unlockedLevel: nextUnlocked,
            seedLabel: finalBoard.config.seedLabel,
          }),
        })
        if (res.ok) {
          const data = await res.json()
          if (Array.isArray(data.entries)) setLeaderboard(data.entries)
          if (typeof data.highestLevel === 'number') setHighestLevel(data.highestLevel)
          setSavedNotice(data.isNewRecord ? '🏆 New #1 Leaderboard Record!' : 'Score saved to leaderboard')
        }
      } catch {
        // Non-fatal
      } finally {
        setSavingScore(false)
      }
    },
    [highestLevel, scope],
  )

  const handleSound = useCallback(
    (kind: 'swap' | 'invalid' | 'match' | 'blast' | 'rainbow' | 'win', combo = 1) => {
      if (kind === 'swap') {
        playTone(audioCtxRef, muted, 320, 0.06, 'sine', 0.04)
      } else if (kind === 'invalid') {
        playTone(audioCtxRef, muted, 165, 0.1, 'triangle', 0.06)
      } else if (kind === 'match') {
        playTone(audioCtxRef, muted, 440 + combo * 75, 0.12, 'sine', 0.07)
      } else if (kind === 'blast') {
        playTone(audioCtxRef, muted, 125, 0.24, 'sawtooth', 0.09)
        playTone(audioCtxRef, muted, 520 + combo * 65, 0.16, 'sine', 0.07)
      } else if (kind === 'rainbow') {
        playTone(audioCtxRef, muted, 523, 0.15, 'triangle', 0.08)
        setTimeout(() => playTone(audioCtxRef, muted, 659, 0.16, 'triangle', 0.08), 70)
        setTimeout(() => playTone(audioCtxRef, muted, 784, 0.22, 'triangle', 0.09), 140)
      } else if (kind === 'win') {
        playTone(audioCtxRef, muted, 587, 0.15, 'triangle', 0.09)
        setTimeout(() => playTone(audioCtxRef, muted, 880, 0.28, 'triangle', 0.09), 140)
      }
    },
    [muted],
  )

  const handleWaveUpdate = useCallback(
    (payload: { score: number; rainbowCharge: number; objectives: LevelObjective[]; movesLeft: number }) => {
      setHudScore(payload.score)
      setHudCharge(payload.rainbowCharge)
      setHudObjectives(payload.objectives)
      setHudMoves(payload.movesLeft)
    },
    [],
  )

  const handleMoveComplete = useCallback(
    (nextState: BoardState) => {
      setHintPair(null)
      setBoard(nextState)
      setHudScore(nextState.score)
      setHudMoves(nextState.movesLeft)
      setHudCharge(nextState.rainbowCharge)
      setHudObjectives(nextState.objectives)

      if (nextState.status === 'won') {
        if (mode === 'levels') {
          setHighestLevel((prev) => Math.max(prev, levelNumber + 1))
        }
        void submitScore(nextState)
      } else if (nextState.status === 'lost') {
        void submitScore(nextState)
      }
    },
    [levelNumber, mode, submitScore],
  )

  const handleHint = () => {
    setHintPair(findHintMove(board.grid))
  }

  const handleShare = () => {
    if (!onShareScore) return
    const modeLabel =
      board.config.mode === 'daily'
        ? `Daily Challenge (Seed #${board.config.seedLabel})`
        : board.config.mode === 'endless'
          ? 'Endless Zen'
          : `Level ${board.config.levelNumber}`
    onShareScore(
      `🏆 **Sanctuary Match-3** — Scored **${hudScore.toLocaleString()}** on ${modeLabel}! (100% Fair Seed \`#${board.config.seedLabel}\`)`,
    )
  }

  const themeMeta = CANVAS_THEMES[theme]

  return (
    <div
      className={`mx-auto flex w-full flex-col gap-3 select-none ${
        compact ? 'max-w-[540px] p-2' : 'max-w-[660px] p-4'
      }`}
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 shadow-sm">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-amber-500" />
          <div>
            <h2 className="text-sm font-bold leading-tight text-foreground">{title}</h2>
            <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <ShieldCheck className="size-3 text-emerald-500" />
              <span>Shared Fair Seed #{board.config.seedLabel} · 60fps Canvas</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['levels', 'daily', 'endless'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => handleModeChange(m)}
              className={`rounded-md px-2 py-1 text-[11px] font-medium capitalize transition-colors ${
                mode === m
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground hover:text-foreground'
              }`}
            >
              {m === 'daily' ? 'Daily' : m === 'endless' ? 'Zen' : 'Levels'}
            </button>
          ))}
          <select
            aria-label="Board theme"
            value={theme}
            onChange={(e) => setTheme(e.target.value as ThemeId)}
            className="rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground"
          >
            {(Object.keys(CANVAS_THEMES) as ThemeId[]).map((tid) => (
              <option key={tid} value={tid}>
                {CANVAS_THEMES[tid].name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-border text-muted-foreground hover:bg-muted hover:text-foreground"
            title={muted ? 'Unmute chimes' : 'Mute chimes'}
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <button
            type="button"
            onClick={() => setShowLeaderboard((v) => !v)}
            className={`flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
              showLeaderboard
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-500'
                : 'border-border text-muted-foreground hover:bg-muted hover:text-foreground'
            }`}
            title="Leaderboard"
          >
            <Trophy size={13} />
            <span className="hidden sm:inline">Top</span>
          </button>
        </div>
      </div>

      {/* Live HUD Strip */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-card px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {mode === 'levels' ? 'Level' : mode === 'daily' ? 'Daily Seed' : 'Mode'}
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-sm font-bold text-foreground">
            {mode === 'levels' ? (
              <>
                <button
                  type="button"
                  disabled={levelNumber <= 1}
                  onClick={() => {
                    const prev = Math.max(1, levelNumber - 1)
                    setLevelNumber(prev)
                    startBoard(prev, 'levels')
                  }}
                  className="rounded p-0.5 hover:bg-muted disabled:opacity-30"
                >
                  <ChevronLeft size={14} />
                </button>
                <span>#{levelNumber}</span>
                <button
                  type="button"
                  disabled={levelNumber >= highestLevel}
                  onClick={() => {
                    const next = levelNumber + 1
                    setLevelNumber(next)
                    startBoard(next, 'levels')
                  }}
                  className="rounded p-0.5 hover:bg-muted disabled:opacity-30"
                >
                  <ChevronRight size={14} />
                </button>
              </>
            ) : (
              <span className="truncate">{mode === 'daily' ? board.config.seedLabel : 'Endless'}</span>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Moves</div>
          <div
            className={`mt-0.5 text-lg font-extrabold leading-tight ${
              mode !== 'endless' && hudMoves <= 5 ? 'text-rose-500' : 'text-foreground'
            }`}
          >
            {mode === 'endless' ? '∞' : hudMoves}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Score</div>
          <div className="mt-0.5 text-lg font-extrabold leading-tight text-amber-500">
            {hudScore.toLocaleString()}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card px-3 py-2">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-foreground">
            <span>Rainbow Blast</span>
            <span className="font-mono text-foreground">{Math.min(100, hudCharge)}%</span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-400 via-pink-500 to-indigo-500 transition-all duration-300"
              style={{ width: `${Math.min(100, hudCharge)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Objectives & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card/70 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {hudObjectives.map((obj, idx) => {
            const done = obj.current >= obj.target
            return (
              <div
                key={idx}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                  done
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-500'
                    : 'border-border bg-background text-foreground'
                }`}
              >
                {obj.kind === 'crates' && <span>📦 Crates</span>}
                {obj.kind === 'ice' && <span>❄️ Ice</span>}
                {obj.kind === 'score' && <span>✨ Score</span>}
                {obj.kind === 'color' && obj.color !== undefined && (
                  <span className="inline-flex items-center gap-1">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: themeMeta.colors[obj.color]?.main }}
                    />
                    {themeMeta.colors[obj.color]?.label || 'Gems'}
                  </span>
                )}
                <span className="font-mono">
                  {obj.current}/{obj.target}
                </span>
              </div>
            )
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleHint}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            title="Show a valid move"
          >
            <Lightbulb size={12} />
            Hint
          </button>
          <button
            type="button"
            onClick={() => startBoard(levelNumber, mode)}
            className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            title="Restart level (free — no lives timer!)"
          >
            <RotateCcw size={12} />
            Retry
          </button>
          {onShareScore && hudScore > 0 && (
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1 rounded-md bg-primary/15 px-2 py-1 text-[11px] font-medium text-primary hover:bg-primary/25"
              title={channelSlug ? `Share score to #${channelSlug}` : 'Share score to Space'}
            >
              <Share2 size={12} />
              Share
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Leaderboard */}
      {showLeaderboard && (
        <div className="rounded-xl border border-border bg-card p-3 shadow-sm">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold text-foreground">
            <span className="flex items-center gap-1.5">
              <Trophy className="size-3.5 text-amber-500" />
              {spaceId ? 'Space Leaderboard' : 'Portal Leaderboard'} ·{' '}
              <span className="capitalize text-muted-foreground">{mode}</span>
            </span>
            {mode === 'endless' && hudScore > 0 && (
              <button
                type="button"
                disabled={savingScore}
                onClick={() => void submitScore(board)}
                className="rounded bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground hover:opacity-90"
              >
                {savingScore ? 'Saving…' : 'Save Current Score'}
              </button>
            )}
          </div>
          {leaderboard.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No scores recorded yet — finish a round to claim #1!
            </p>
          ) : (
            <div className="space-y-1">
              {leaderboard.slice(0, 8).map((row, idx) => (
                <div
                  key={`${row.userId}-${idx}`}
                  className="flex items-center justify-between rounded-md bg-muted/40 px-2.5 py-1 text-xs"
                >
                  <span className="flex items-center gap-2 font-medium text-foreground">
                    <span className="w-4 font-mono text-[11px] text-amber-500">#{idx + 1}</span>
                    <span>{row.playerName}</span>
                  </span>
                  <span className="font-mono font-bold text-foreground">
                    {row.score.toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 60fps HiDPI Animated Gardenscapes Canvas + Win/Retry Overlay */}
      <div className="relative">
        <Match3Canvas
          board={board}
          theme={theme}
          hintPair={hintPair}
          muted={muted}
          onWaveUpdate={handleWaveUpdate}
          onMoveComplete={handleMoveComplete}
          onSound={handleSound}
        />

        {board.status !== 'playing' && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center rounded-2xl bg-black/75 p-6 text-center backdrop-blur-sm">
            <div className="max-w-xs space-y-3 rounded-2xl border border-amber-500/40 bg-card p-5 shadow-2xl">
              <div className="text-3xl">{board.status === 'won' ? '🎉' : '🌱'}</div>
              <h3 className="text-lg font-bold text-foreground">
                {board.status === 'won' ? 'Sanctuary Cleared!' : 'Out of Moves'}
              </h3>
              <p className="text-xs text-muted-foreground">
                {board.status === 'won'
                  ? `Score: ${board.score.toLocaleString()} · Shared Fair Seed #${board.config.seedLabel}`
                  : 'Zero lives timers, zero paywalls — try the exact same fair board again anytime!'}
              </p>
              {savedNotice && (
                <div className="rounded-full bg-amber-500/15 px-3 py-1 text-[11px] font-semibold text-amber-500">
                  {savedNotice}
                </div>
              )}
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                {board.status === 'won' && mode === 'levels' && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = levelNumber + 1
                      setLevelNumber(next)
                      startBoard(next, 'levels')
                    }}
                    className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
                  >
                    Next Level (#{levelNumber + 1}) →
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => startBoard(levelNumber, mode)}
                  className="rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
                >
                  Play Again
                </button>
                {onShareScore && (
                  <button
                    type="button"
                    onClick={handleShare}
                    className="rounded-lg bg-amber-500/20 px-3 py-2 text-xs font-semibold text-amber-500 hover:bg-amber-500/30"
                  >
                    Share in Space
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Compact Legend */}
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <Flame className="size-3 text-orange-400" />
          4 = Firecracker · 5 = Bomb · 6 = Dynamite · 7+ = TNT
        </span>
        <span>Drag or click to swap · Tap any booster to detonate!</span>
      </div>
    </div>
  )
}
