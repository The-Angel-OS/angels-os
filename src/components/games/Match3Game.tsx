'use client'

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
  BOARD_SIZE,
  createInitialBoard,
  executePlayerMove,
  findHintMove,
  generateLevelConfig,
  isAdjacent,
  type BoardState,
  type BoosterType,
  type Cell,
  type Coord,
  type GameMode,
  type PieceColor,
  type ThemeId,
} from '@/lib/games/gardenscapesEngine'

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

// ---------------------------------------------------------------------------
// Synthesized Web Audio Chimes (Zero External Audio Files, Muteable)
// ---------------------------------------------------------------------------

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
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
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
    // Ignore audio context errors on restricted browsers
  }
}

// ---------------------------------------------------------------------------
// Theme Palettes & Crisp Botanical / Relic / Starfleet SVG Gems
// ---------------------------------------------------------------------------

const THEME_META: Record<
  ThemeId,
  {
    name: string
    boardBg: string
    cellBg: string
    colors: Array<{ fill: string; stroke: string; glow: string; label: string }>
  }
> = {
  garden: {
    name: 'Garden Sanctuary',
    boardBg: 'from-emerald-950/90 via-teal-950/90 to-emerald-950/95',
    cellBg: 'bg-emerald-900/45 border-emerald-700/35',
    colors: [
      { fill: '#e11d48', stroke: '#fda4af', glow: 'rgba(225,29,72,0.45)', label: 'Rose' },
      { fill: '#f59e0b', stroke: '#fde68a', glow: 'rgba(245,158,11,0.45)', label: 'Sunburst' },
      { fill: '#10b981', stroke: '#a7f3d0', glow: 'rgba(16,185,129,0.45)', label: 'Leaf' },
      { fill: '#0ea5e9', stroke: '#bae6fd', glow: 'rgba(14,165,233,0.45)', label: 'Dewdrop' },
      { fill: '#9333ea', stroke: '#e9d5ff', glow: 'rgba(147,51,234,0.45)', label: 'Orchid' },
      { fill: '#d97706', stroke: '#fed7aa', glow: 'rgba(217,119,6,0.45)', label: 'Acorn' },
    ],
  },
  clearwater: {
    name: 'Clearwater Sunset',
    boardBg: 'from-slate-950/95 via-sky-950/90 to-amber-950/85',
    cellBg: 'bg-sky-900/35 border-sky-600/30',
    colors: [
      { fill: '#f97316', stroke: '#fed7aa', glow: 'rgba(249,115,22,0.45)', label: 'Sunset' },
      { fill: '#eab308', stroke: '#fef08a', glow: 'rgba(234,179,8,0.45)', label: 'Sol' },
      { fill: '#14b8a6', stroke: '#99f6e4', glow: 'rgba(20,184,166,0.45)', label: 'Palm' },
      { fill: '#38bdf8', stroke: '#e0f2fe', glow: 'rgba(56,189,248,0.45)', label: 'Wave' },
      { fill: '#ec4899', stroke: '#fbcfe8', glow: 'rgba(236,72,153,0.45)', label: 'Coral' },
      { fill: '#a855f7', stroke: '#e9d5ff', glow: 'rgba(168,85,247,0.45)', label: 'Twilight' },
    ],
  },
  starfleet: {
    name: 'Starfleet Crystals',
    boardBg: 'from-slate-950 via-indigo-950/95 to-slate-950',
    cellBg: 'bg-indigo-950/55 border-indigo-500/25',
    colors: [
      { fill: '#ef4444', stroke: '#fecaca', glow: 'rgba(239,68,68,0.5)', label: 'Command' },
      { fill: '#f59e0b', stroke: '#fef3c7', glow: 'rgba(245,158,11,0.5)', label: 'Ops Gold' },
      { fill: '#22c55e', stroke: '#bbf7d0', glow: 'rgba(34,197,94,0.5)', label: 'Vulcan' },
      { fill: '#3b82f6', stroke: '#bfdbfe', glow: 'rgba(59,130,246,0.5)', label: 'Science' },
      { fill: '#a855f7', stroke: '#e9d5ff', glow: 'rgba(168,85,247,0.5)', label: 'Nebula' },
      { fill: '#06b6d4', stroke: '#cffafe', glow: 'rgba(6,182,212,0.5)', label: 'Dilithium' },
    ],
  },
  old_world: {
    name: 'Old World Relics',
    boardBg: 'from-stone-950 via-amber-950/90 to-stone-950',
    cellBg: 'bg-stone-900/60 border-amber-700/30',
    colors: [
      { fill: '#b91c1c', stroke: '#fca5a5', glow: 'rgba(185,28,28,0.45)', label: 'Brick' },
      { fill: '#d97706', stroke: '#fde68a', glow: 'rgba(217,119,6,0.45)', label: 'Dome' },
      { fill: '#059669', stroke: '#a7f3d0', glow: 'rgba(5,150,105,0.45)', label: 'Patina' },
      { fill: '#0284c7', stroke: '#bae6fd', glow: 'rgba(2,132,199,0.45)', label: 'Atlas' },
      { fill: '#7c3aed', stroke: '#ddd6fe', glow: 'rgba(124,58,237,0.45)', label: 'Aether' },
      { fill: '#ca8a04', stroke: '#fef08a', glow: 'rgba(202,138,4,0.45)', label: 'Brass' },
    ],
  },
}

function GemSvg({ color, theme }: { color: PieceColor; theme: ThemeId }) {
  const palette = THEME_META[theme].colors[color] || THEME_META.garden.colors[0]!
  return (
    <svg viewBox="0 0 40 40" className="h-[80%] w-[80%] drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)]">
      {color === 0 && (
        /* Blossom / Ruby Rose */
        <g>
          <path
            d="M20 5 C25 5 28 9 27 13 C32 13 35 17 34 22 C33 27 28 29 25 28 C25 33 20 36 20 36 C20 36 15 33 15 28 C12 29 7 27 6 22 C5 17 8 13 13 13 C12 9 15 5 20 5 Z"
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth="1.6"
          />
          <circle cx="17" cy="14" r="3" fill="white" fillOpacity="0.4" />
        </g>
      )}
      {color === 1 && (
        /* Sunburst / Golden Gem */
        <g>
          <polygon
            points="20,4 24.5,13 35,14 27,21 29.5,32 20,26.5 10.5,32 13,21 5,14 15.5,13"
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="20" cy="19" r="4.5" fill="white" fillOpacity="0.38" />
        </g>
      )}
      {color === 2 && (
        /* Emerald Garden Leaf */
        <g>
          <path
            d="M32 7 C18 7 8 16 8 30 C8 32 10 33 12 33 C25 33 33 23 33 9 C33 8 32.5 7 32 7 Z"
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth="1.6"
          />
          <path d="M12 29 L27 13" stroke="white" strokeOpacity="0.55" strokeWidth="1.8" strokeLinecap="round" />
        </g>
      )}
      {color === 3 && (
        /* Sapphire Dewdrop */
        <g>
          <path
            d="M20 5 C20 5 32 18 32 25 C32 31.6 26.6 36 20 36 C13.4 36 8 31.6 8 25 C8 18 20 5 20 5 Z"
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth="1.6"
          />
          <ellipse cx="15.5" cy="22" rx="2.5" ry="4.5" transform="rotate(-18 15.5 22)" fill="white" fillOpacity="0.45" />
        </g>
      )}
      {color === 4 && (
        /* Amethyst Faceted Diamond */
        <g>
          <polygon
            points="20,4 34,16 28,35 12,35 6,16"
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <polygon points="20,8 28,17 20,24 12,17" fill="white" fillOpacity="0.3" />
        </g>
      )}
      {color === 5 && (
        /* Amber Hex / Acorn Shield */
        <g>
          <polygon
            points="20,4 33,11.5 33,28.5 20,36 7,28.5 7,11.5"
            fill={palette.fill}
            stroke={palette.stroke}
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="17" cy="14" r="3.2" fill="white" fillOpacity="0.4" />
        </g>
      )}
    </svg>
  )
}

function BoosterSvg({ booster }: { booster: BoosterType }) {
  if (booster === 'firecracker') {
    return (
      <svg viewBox="0 0 40 40" className="h-[86%] w-[86%] animate-pulse drop-shadow-[0_0_8px_rgba(249,115,22,0.85)]">
        <rect x="14" y="11" width="12" height="22" rx="4" fill="#ef4444" stroke="#fef08a" strokeWidth="1.8" />
        <path d="M14 17 L26 22 M14 23 L26 28" stroke="#fde047" strokeWidth="2.2" />
        <path d="M20 11 C20 7 24 6 26 4" stroke="#fb923c" strokeWidth="2" fill="none" strokeLinecap="round" />
        <circle cx="27" cy="4" r="3" fill="#fef08a" />
      </svg>
    )
  }
  if (booster === 'bomb') {
    return (
      <svg viewBox="0 0 40 40" className="h-[88%] w-[88%] drop-shadow-[0_0_10px_rgba(245,158,11,0.85)]">
        <circle cx="19" cy="23" r="12" fill="#1e293b" stroke="#f59e0b" strokeWidth="2" />
        <ellipse cx="15" cy="19" rx="3" ry="4" transform="rotate(-25 15 19)" fill="white" fillOpacity="0.35" />
        <path d="M24 12 C27 8 30 8 32 6" stroke="#fbbf24" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        <circle cx="33" cy="6" r="3.2" fill="#fef08a" />
      </svg>
    )
  }
  if (booster === 'dynamite') {
    return (
      <svg viewBox="0 0 40 40" className="h-[88%] w-[88%] drop-shadow-[0_0_10px_rgba(239,68,68,0.9)]">
        <rect x="8" y="13" width="7" height="21" rx="2.5" fill="#dc2626" stroke="#fca5a5" strokeWidth="1.3" />
        <rect x="16.5" y="11" width="7" height="23" rx="2.5" fill="#ef4444" stroke="#fecaca" strokeWidth="1.3" />
        <rect x="25" y="13" width="7" height="21" rx="2.5" fill="#dc2626" stroke="#fca5a5" strokeWidth="1.3" />
        <rect x="7" y="19" width="26" height="5" rx="1.5" fill="#1e293b" stroke="#fbbf24" strokeWidth="1.2" />
        <circle cx="20" cy="6" r="3.2" fill="#fde047" />
      </svg>
    )
  }
  if (booster === 'tnt') {
    return (
      <svg viewBox="0 0 40 40" className="h-[90%] w-[90%] drop-shadow-[0_0_12px_rgba(245,158,11,0.95)]">
        <rect x="7" y="7" width="26" height="26" rx="6" fill="#92400e" stroke="#fbbf24" strokeWidth="2" />
        <rect x="7" y="15" width="26" height="10" fill="#dc2626" />
        <text x="20" y="22.5" textAnchor="middle" fontSize="8.5" fontWeight="900" fill="#fef08a" fontFamily="sans-serif">
          TNT
        </text>
      </svg>
    )
  }
  /* Rainbow Blast Orb */
  return (
    <svg viewBox="0 0 40 40" className="h-[90%] w-[90%] animate-[spin_5s_linear_infinite] drop-shadow-[0_0_12px_rgba(168,85,247,0.95)]">
      <defs>
        <radialGradient id="rbOrb" cx="35%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="30%" stopColor="#fde047" />
          <stop offset="55%" stopColor="#ec4899" />
          <stop offset="80%" stopColor="#6366f1" />
          <stop offset="100%" stopColor="#06b6d4" />
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="14" fill="url(#rbOrb)" stroke="#ffffff" strokeWidth="2" />
      <polygon points="20,9 22.5,17.5 31,20 22.5,22.5 20,31 17.5,22.5 9,20 17.5,17.5" fill="white" fillOpacity="0.85" />
    </svg>
  )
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
  const [selected, setSelected] = useState<Coord | null>(null)
  const [hintPair, setHintPair] = useState<[Coord, Coord] | null>(null)
  const [flashKeys, setFlashKeys] = useState<Set<string>>(new Set())
  const [banner, setBanner] = useState<string | null>(null)
  const [muted, setMuted] = useState<boolean>(false)
  const [showLeaderboard, setShowLeaderboard] = useState<boolean>(false)
  const [leaderboard, setLeaderboard] = useState<LeaderboardRow[]>([])
  const [savingScore, setSavingScore] = useState<boolean>(false)
  const [savedNotice, setSavedNotice] = useState<string | null>(null)

  const audioCtxRef = useRef<AudioContext | null>(null)
  const pointerStartRef = useRef<{ row: number; col: number; x: number; y: number } | null>(null)
  const bannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const submittedRunRef = useRef<string>('')

  const scope = spaceId ? `space:${spaceId}` : 'portal'

  const showBanner = useCallback((text: string) => {
    setBanner(text)
    if (bannerTimerRef.current) clearTimeout(bannerTimerRef.current)
    bannerTimerRef.current = setTimeout(() => setBanner(null), 1350)
  }, [])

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
          setHighestLevel((prev) => Math.max(prev, data.highestLevel))
        }
      } catch {
        // Offline / guest fallback — game still plays 100% locally!
      }
    },
    [scope],
  )

  useEffect(() => {
    void fetchLeaderboard(mode)
  }, [fetchLeaderboard, mode])

  const startBoard = useCallback((lvl: number, nextMode: GameMode) => {
    const cfg = generateLevelConfig(lvl, nextMode)
    setBoard(createInitialBoard(cfg))
    setSelected(null)
    setHintPair(null)
    setFlashKeys(new Set())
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

  const performMove = useCallback(
    (a: Coord, b: Coord) => {
      const result = executePlayerMove(board, a, b)
      if (!result.valid) {
        playTone(audioCtxRef, muted, 180, 0.08, 'triangle', 0.05)
        setSelected(null)
        return
      }

      setSelected(null)
      setHintPair(null)

      // Flash affected tiles + play ascending combo audio
      const keys = new Set<string>()
      let maxCombo = 1
      let hadBlast = false
      let spawnedRainbow = false
      for (const step of result.steps) {
        for (const pt of step.cleared) keys.add(`${pt.row},${pt.col}`)
        if (step.combo > maxCombo) maxCombo = step.combo
        if (step.blasts.length > 0) hadBlast = true
        if (step.rainbowSpawnedAt) spawnedRainbow = true
      }
      setFlashKeys(keys)
      setTimeout(() => setFlashKeys(new Set()), 240)

      if (hadBlast) {
        playTone(audioCtxRef, muted, 140, 0.22, 'sawtooth', 0.09)
        playTone(audioCtxRef, muted, 520 + maxCombo * 60, 0.16, 'sine', 0.07)
      } else {
        playTone(audioCtxRef, muted, 440 + maxCombo * 70, 0.12, 'sine', 0.07)
      }

      if (spawnedRainbow) {
        showBanner('✨ RAINBOW BLAST READY!')
      } else if (maxCombo >= 3) {
        showBanner(`🔥 ${maxCombo}× CASCADE!`)
      } else if (maxCombo === 2) {
        showBanner('✨ 2× COMBO!')
      }

      setBoard(result.nextState)

      if (result.nextState.status === 'won') {
        playTone(audioCtxRef, muted, 660, 0.16, 'triangle', 0.09)
        setTimeout(() => playTone(audioCtxRef, muted, 880, 0.25, 'triangle', 0.09), 140)
        if (mode === 'levels') {
          setHighestLevel((prev) => Math.max(prev, levelNumber + 1))
        }
        void submitScore(result.nextState)
      } else if (result.nextState.status === 'lost') {
        void submitScore(result.nextState)
      }
    },
    [board, levelNumber, mode, muted, showBanner, submitScore],
  )

  const handleCellClick = (cell: Cell) => {
    if (board.status !== 'playing' || !cell.active || cell.crate > 0) return

    // Tapping a booster while nothing else is selected detonates it in place (Gardenscapes signature!)
    if (!selected) {
      if (cell.booster) {
        performMove({ row: cell.row, col: cell.col }, { row: cell.row, col: cell.col })
        return
      }
      setSelected({ row: cell.row, col: cell.col })
      return
    }

    if (selected.row === cell.row && selected.col === cell.col) {
      setSelected(null)
      return
    }

    if (isAdjacent(selected, { row: cell.row, col: cell.col })) {
      performMove(selected, { row: cell.row, col: cell.col })
    } else if (cell.booster) {
      performMove({ row: cell.row, col: cell.col }, { row: cell.row, col: cell.col })
    } else {
      setSelected({ row: cell.row, col: cell.col })
    }
  }

  const handlePointerDown = (cell: Cell, e: React.PointerEvent) => {
    if (board.status !== 'playing' || !cell.active || cell.crate > 0) return
    pointerStartRef.current = { row: cell.row, col: cell.col, x: e.clientX, y: e.clientY }
  }

  const handlePointerUp = (e: React.PointerEvent) => {
    const start = pointerStartRef.current
    pointerStartRef.current = null
    if (!start) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    const dist = Math.hypot(dx, dy)
    if (dist < 18) return // handled as click

    let targetRow = start.row
    let targetCol = start.col
    if (Math.abs(dx) > Math.abs(dy)) {
      targetCol += dx > 0 ? 1 : -1
    } else {
      targetRow += dy > 0 ? 1 : -1
    }
    if (targetRow >= 0 && targetRow < BOARD_SIZE && targetCol >= 0 && targetCol < BOARD_SIZE) {
      performMove({ row: start.row, col: start.col }, { row: targetRow, col: targetCol })
    }
  }

  const handleHint = () => {
    const move = findHintMove(board.grid)
    setHintPair(move)
    if (!move) showBanner('No moves — reshuffling!')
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
      `🏆 **Sanctuary Match-3** — Scored **${board.score.toLocaleString()}** on ${modeLabel}! (100% Fair Seed \`#${board.config.seedLabel}\`)`,
    )
    showBanner('Shared to Space!')
  }

  const themeMeta = THEME_META[theme]
  const hintKeySet = useMemo(() => {
    const s = new Set<string>()
    if (hintPair) {
      s.add(`${hintPair[0].row},${hintPair[0].col}`)
      s.add(`${hintPair[1].row},${hintPair[1].col}`)
    }
    return s
  }, [hintPair])

  return (
    <div
      className={`mx-auto flex w-full flex-col gap-3 select-none ${
        compact ? 'max-w-[540px] p-2' : 'max-w-[680px] p-4'
      }`}
    >
      {/* Top Bar: Title, Modes, Theme, Audio & Leaderboard */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 shadow-sm">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-amber-500" />
          <div>
            <h2 className="text-sm font-bold leading-tight text-foreground">{title}</h2>
            <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <ShieldCheck className="size-3 text-emerald-500" />
              <span>Unrigged Fair Seed #{board.config.seedLabel}</span>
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
            {(Object.keys(THEME_META) as ThemeId[]).map((tid) => (
              <option key={tid} value={tid}>
                {THEME_META[tid].name}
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

      {/* HUD Strip: Level Nav, Moves, Score, Objectives & Rainbow Blast Meter */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-card px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
            {mode === 'levels' ? 'Level' : mode === 'daily' ? 'Daily Board' : 'Mode'}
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
              mode !== 'endless' && board.movesLeft <= 5 ? 'text-rose-500' : 'text-foreground'
            }`}
          >
            {mode === 'endless' ? '∞' : board.movesLeft}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground">Score</div>
          <div className="mt-0.5 text-lg font-extrabold leading-tight text-amber-500">
            {board.score.toLocaleString()}
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card px-3 py-2">
          <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-muted-foreground">
            <span>Rainbow Blast</span>
            <span className="font-mono text-foreground">{Math.min(100, board.rainbowCharge)}%</span>
          </div>
          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-400 via-pink-500 to-indigo-500 transition-all duration-300"
              style={{ width: `${Math.min(100, board.rainbowCharge)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Objectives Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card/70 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {board.objectives.map((obj, idx) => {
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
                      style={{ backgroundColor: themeMeta.colors[obj.color]?.fill }}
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
          {onShareScore && board.score > 0 && (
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

      {/* Collapsible Leaderboard Drawer */}
      {showLeaderboard && (
        <div className="rounded-xl border border-border bg-card p-3 shadow-sm">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold text-foreground">
            <span className="flex items-center gap-1.5">
              <Trophy className="size-3.5 text-amber-500" />
              {spaceId ? 'Space Leaderboard' : 'Portal Leaderboard'} ·{' '}
              <span className="capitalize text-muted-foreground">{mode}</span>
            </span>
            {mode === 'endless' && board.score > 0 && (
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

      {/* 9x9 Sculpted Gardenscapes Board */}
      <div
        className={`relative aspect-square w-full overflow-hidden rounded-2xl border-2 border-amber-500/30 bg-gradient-to-br p-2 shadow-xl ${themeMeta.boardBg}`}
        style={{ touchAction: 'none' }}
        onPointerUp={handlePointerUp}
      >
        {/* Floating Combo Banner */}
        {banner && (
          <div className="pointer-events-none absolute inset-x-0 top-4 z-20 flex justify-center">
            <div className="rounded-full border border-amber-300/60 bg-black/75 px-4 py-1 text-xs font-extrabold tracking-wide text-amber-300 shadow-lg backdrop-blur-sm">
              {banner}
            </div>
          </div>
        )}

        <div className="grid h-full w-full grid-cols-9 grid-rows-9 gap-1">
          {board.grid.flat().map((cell) => {
            const key = `${cell.row},${cell.col}`
            if (!cell.active) {
              return <div key={key} className="rounded-lg bg-transparent" />
            }
            const isSelected = selected?.row === cell.row && selected?.col === cell.col
            const isHinted = hintKeySet.has(key)
            const isFlashing = flashKeys.has(key)

            return (
              <button
                key={key}
                type="button"
                onClick={() => handleCellClick(cell)}
                onPointerDown={(e) => handlePointerDown(cell, e)}
                className={`relative flex items-center justify-center rounded-lg border transition-transform duration-150 ${
                  themeMeta.cellBg
                } ${
                  isSelected
                    ? 'z-10 scale-110 ring-2 ring-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.75)]'
                    : isHinted
                      ? 'ring-2 ring-emerald-400/90 animate-pulse'
                      : 'hover:brightness-110 active:scale-95'
                } ${isFlashing ? 'scale-110 bg-amber-300/35' : ''}`}
                aria-label={`Row ${cell.row + 1} Column ${cell.col + 1}`}
              >
                {/* Wooden Crate Obstacle */}
                {cell.crate > 0 ? (
                  <div
                    className={`flex h-[88%] w-[88%] items-center justify-center rounded-md border-2 shadow-inner ${
                      cell.crate === 2
                        ? 'border-amber-400/80 bg-amber-900/95'
                        : 'border-amber-700/80 bg-amber-800/85'
                    }`}
                  >
                    <div className="h-full w-full rounded-sm border border-dashed border-amber-300/30 flex items-center justify-center text-[10px] font-bold text-amber-200/80">
                      {cell.crate === 2 ? 'II' : ''}
                    </div>
                  </div>
                ) : cell.booster ? (
                  <BoosterSvg booster={cell.booster} />
                ) : cell.color !== null ? (
                  <GemSvg color={cell.color} theme={theme} />
                ) : null}

                {/* Frosted Ice Overlay */}
                {cell.ice > 0 && (
                  <span className="pointer-events-none absolute inset-0.5 rounded-md border border-sky-200/75 bg-sky-300/25 backdrop-blur-[1px]" />
                )}
              </button>
            )
          })}
        </div>

        {/* Win / Out-of-Moves Modal Overlay (Zero Paywall — Instant Free Retry!) */}
        {board.status !== 'playing' && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/75 p-6 text-center backdrop-blur-sm">
            <div className="max-w-xs space-y-3 rounded-2xl border border-amber-500/40 bg-card p-5 shadow-2xl">
              <div className="text-3xl">{board.status === 'won' ? '🎉' : '🌱'}</div>
              <h3 className="text-lg font-bold text-foreground">
                {board.status === 'won' ? 'Sanctuary Cleared!' : 'Out of Moves'}
              </h3>
              <p className="text-xs text-muted-foreground">
                {board.status === 'won'
                  ? `Score: ${board.score.toLocaleString()} · Fair Seed #${board.config.seedLabel}`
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
        <span>Tap any booster to detonate · Swap 2 boosters to fuse!</span>
      </div>
    </div>
  )
}
