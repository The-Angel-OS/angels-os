'use client'

import React, { useEffect, useRef } from 'react'
import {
  BOARD_SIZE,
  canInteractCell,
  executePlayerMove,
  isAdjacent,
  isValidSwap,
  type BoardState,
  type BoosterType,
  type Cell,
  type Coord,
  type LevelObjective,
  type PieceColor,
  type ResolutionStep,
  type ThemeId,
} from '@/lib/games/gardenscapesEngine'

// ---------------------------------------------------------------------------
// Palette Definitions (Gardenscapes Garden Sanctuary + Portal Themes)
// ---------------------------------------------------------------------------

export const CANVAS_THEMES: Record<
  ThemeId,
  {
    name: string
    frameBg: string
    cellLight: string
    cellDark: string
    cellBorder: string
    colors: Array<{ main: string; light: string; dark: string; label: string }>
  }
> = {
  garden: {
    name: 'Garden Sanctuary',
    frameBg: '#0f291e',
    cellLight: 'rgba(26, 69, 50, 0.78)',
    cellDark: 'rgba(18, 52, 37, 0.82)',
    cellBorder: 'rgba(74, 222, 128, 0.14)',
    colors: [
      { main: '#e11d48', light: '#fda4af', dark: '#881337', label: 'Apple' },
      { main: '#f59e0b', light: '#fef08a', dark: '#92400e', label: 'Pear' },
      { main: '#16a34a', light: '#86efac', dark: '#14532d', label: 'Leaf' },
      { main: '#0ea5e9', light: '#bae6fd', dark: '#0c4a6e', label: 'Dewdrop' },
      { main: '#c026d3', light: '#f5d0fe', dark: '#701a75', label: 'Blossom' },
      { main: '#d97706', light: '#fde68a', dark: '#78350f', label: 'Acorn' },
    ],
  },
  clearwater: {
    name: 'Clearwater Sunset',
    frameBg: '#0c1d33',
    cellLight: 'rgba(19, 49, 82, 0.78)',
    cellDark: 'rgba(14, 38, 66, 0.84)',
    cellBorder: 'rgba(56, 189, 248, 0.16)',
    colors: [
      { main: '#f97316', light: '#fed7aa', dark: '#9a3412', label: 'Sunset' },
      { main: '#eab308', light: '#fef08a', dark: '#854d0e', label: 'Sol' },
      { main: '#14b8a6', light: '#99f6e4', dark: '#115e59', label: 'Palm' },
      { main: '#38bdf8', light: '#e0f2fe', dark: '#0369a1', label: 'Wave' },
      { main: '#ec4899', light: '#fbcfe8', dark: '#9d174d', label: 'Coral' },
      { main: '#a855f7', light: '#e9d5ff', dark: '#6b21a8', label: 'Twilight' },
    ],
  },
  starfleet: {
    name: 'Starfleet Crystals',
    frameBg: '#0b1024',
    cellLight: 'rgba(26, 35, 74, 0.78)',
    cellDark: 'rgba(18, 25, 56, 0.84)',
    cellBorder: 'rgba(129, 140, 248, 0.16)',
    colors: [
      { main: '#ef4444', light: '#fecaca', dark: '#991b1b', label: 'Command' },
      { main: '#f59e0b', light: '#fef3c7', dark: '#92400e', label: 'Ops Gold' },
      { main: '#22c55e', light: '#bbf7d0', dark: '#166534', label: 'Vulcan' },
      { main: '#3b82f6', light: '#bfdbfe', dark: '#1e3a8a', label: 'Science' },
      { main: '#a855f7', light: '#e9d5ff', dark: '#581c87', label: 'Nebula' },
      { main: '#06b6d4', light: '#cffafe', dark: '#164e63', label: 'Dilithium' },
    ],
  },
  old_world: {
    name: 'Old World Relics',
    frameBg: '#1c1510',
    cellLight: 'rgba(54, 41, 30, 0.8)',
    cellDark: 'rgba(40, 30, 22, 0.86)',
    cellBorder: 'rgba(245, 158, 11, 0.16)',
    colors: [
      { main: '#b91c1c', light: '#fca5a5', dark: '#7f1d1d', label: 'Brick' },
      { main: '#d97706', light: '#fde68a', dark: '#78350f', label: 'Dome' },
      { main: '#059669', light: '#a7f3d0', dark: '#064e3b', label: 'Patina' },
      { main: '#0284c7', light: '#bae6fd', dark: '#0c4a6e', label: 'Atlas' },
      { main: '#7c3aed', light: '#ddd6fe', dark: '#4c1d95', label: 'Aether' },
      { main: '#ca8a04', light: '#fef08a', dark: '#713f12', label: 'Brass' },
    ],
  },
}

// ---------------------------------------------------------------------------
// Particle, Shockwave, Lightning & Floating Text Types
// ---------------------------------------------------------------------------

interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  color: string
  alpha: number
  life: number
  maxLife: number
  shape: 'circle' | 'shard' | 'splinter' | 'spark'
  rotation: number
  vRot: number
  gravity: number
}

interface Shockwave {
  x: number
  y: number
  radius: number
  maxRadius: number
  color: string
  life: number
  maxLife: number
  lineWidth: number
}

interface LightningBolt {
  x1: number
  y1: number
  x2: number
  y2: number
  color: string
  life: number
  maxLife: number
}

interface FloatingText {
  x: number
  y: number
  text: string
  color: string
  life: number
  maxLife: number
  scale: number
}

interface DropTween {
  uid: number
  fromRow: number
  toRow: number
  col: number
  cell: Cell
}

type AnimState =
  | { kind: 'idle' }
  | {
      kind: 'bouncing'
      a: Coord
      b: Coord
      startTime: number
      duration: number
    }
  | {
      kind: 'swapping'
      a: Coord
      b: Coord
      startTime: number
      duration: number
      steps: ResolutionStep[]
      finalState: BoardState
    }
  | {
      kind: 'popping'
      stepIdx: number
      startTime: number
      duration: number
      steps: ResolutionStep[]
      finalState: BoardState
      spawnedEffects: boolean
    }
  | {
      kind: 'dropping'
      stepIdx: number
      startTime: number
      duration: number
      steps: ResolutionStep[]
      finalState: BoardState
      tweens: DropTween[]
    }

interface DragState {
  cell: Coord
  startX: number
  startY: number
  curX: number
  curY: number
  axis: 'x' | 'y' | null
  target: Coord | null
  progress: number // 0..1
}

export interface Match3CanvasProps {
  board: BoardState
  theme: ThemeId
  hintPair: [Coord, Coord] | null
  muted: boolean
  onWaveUpdate: (payload: {
    score: number
    rainbowCharge: number
    objectives: LevelObjective[]
    movesLeft: number
  }) => void
  onMoveComplete: (nextState: BoardState) => void
  onSound: (kind: 'swap' | 'invalid' | 'match' | 'blast' | 'rainbow' | 'win', combo?: number) => void
}

// ---------------------------------------------------------------------------
// Easing Helpers
// ---------------------------------------------------------------------------

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

function easeOutBounce(t: number): number {
  const n1 = 7.5625
  const d1 = 2.75
  if (t < 1 / d1) return n1 * t * t
  if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75
  if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375
  return n1 * (t -= 2.625 / d1) * t + 0.984375
}

// ---------------------------------------------------------------------------
// Gardenscapes-Style Painted Piece & Booster Drawing Helpers
// ---------------------------------------------------------------------------

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function drawCrate(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, hp: 1 | 2) {
  const s = size * 0.86
  const x = cx - s / 2
  const y = cy - s / 2

  ctx.save()
  const grad = ctx.createLinearGradient(x, y, x, y + s)
  grad.addColorStop(0, hp === 2 ? '#b45309' : '#92400e')
  grad.addColorStop(1, hp === 2 ? '#78350f' : '#5c2808')

  drawRoundedRect(ctx, x, y, s, s, s * 0.14)
  ctx.fillStyle = grad
  ctx.fill()
  ctx.lineWidth = hp === 2 ? 2.5 : 1.6
  ctx.strokeStyle = hp === 2 ? '#fbbf24' : '#d97706'
  ctx.stroke()

  // Wood slats
  ctx.strokeStyle = 'rgba(0,0,0,0.32)'
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.moveTo(x + 3, y + s * 0.34)
  ctx.lineTo(x + s - 3, y + s * 0.34)
  ctx.moveTo(x + 3, y + s * 0.67)
  ctx.lineTo(x + s - 3, y + s * 0.67)
  ctx.stroke()

  if (hp === 2) {
    // Diagonal reinforced brace + brass corner studs
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.5)'
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.moveTo(x + s * 0.18, y + s * 0.18)
    ctx.lineTo(x + s * 0.82, y + s * 0.82)
    ctx.stroke()
    ctx.fillStyle = '#fde68a'
    const pad = s * 0.14
    for (const [px, py] of [
      [x + pad, y + pad],
      [x + s - pad, y + pad],
      [x + pad, y + s - pad],
      [x + s - pad, y + s - pad],
    ]) {
      ctx.beginPath()
      ctx.arc(px!, py!, s * 0.055, 0, Math.PI * 2)
      ctx.fill()
    }
  } else {
    // Cracked wood line so 1-hit crate is unmistakably damaged
    ctx.strokeStyle = 'rgba(255, 237, 213, 0.55)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(x + s * 0.25, y + s * 0.2)
    ctx.lineTo(x + s * 0.52, y + s * 0.48)
    ctx.lineTo(x + s * 0.42, y + s * 0.62)
    ctx.lineTo(x + s * 0.72, y + s * 0.82)
    ctx.stroke()
  }
  ctx.restore()
}

function drawPiece(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  color: PieceColor,
  theme: ThemeId,
  scale = 1,
) {
  const palette = CANVAS_THEMES[theme].colors[color] || CANVAS_THEMES.garden.colors[0]!
  const r = size * 0.36 * scale

  ctx.save()
  ctx.translate(cx, cy)

  // Soft drop shadow
  ctx.shadowColor = 'rgba(0, 0, 0, 0.42)'
  ctx.shadowBlur = size * 0.12
  ctx.shadowOffsetY = size * 0.05

  const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r * 1.15)
  grad.addColorStop(0, palette.light)
  grad.addColorStop(0.45, palette.main)
  grad.addColorStop(1, palette.dark)

  ctx.fillStyle = grad
  ctx.strokeStyle = palette.light
  ctx.lineWidth = Math.max(1.2, size * 0.028)

  if (color === 0) {
    // Glossy Garden Apple
    ctx.beginPath()
    ctx.moveTo(0, -r * 0.72)
    ctx.bezierCurveTo(r * 0.85, -r * 1.12, r * 1.18, 0, r * 0.62, r * 0.82)
    ctx.bezierCurveTo(r * 0.3, r * 1.05, r * 0.1, r * 0.9, 0, r * 0.78)
    ctx.bezierCurveTo(-r * 0.1, r * 0.9, -r * 0.3, r * 1.05, -r * 0.62, r * 0.82)
    ctx.bezierCurveTo(-r * 1.18, 0, -r * 0.85, -r * 1.12, 0, -r * 0.72)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    // Tiny green leaf & stem
    ctx.shadowColor = 'transparent'
    ctx.strokeStyle = '#78350f'
    ctx.lineWidth = Math.max(1.5, size * 0.04)
    ctx.beginPath()
    ctx.moveTo(0, -r * 0.7)
    ctx.quadraticCurveTo(r * 0.1, -r * 1.05, r * 0.22, -r * 1.12)
    ctx.stroke()
    ctx.fillStyle = '#4ade80'
    ctx.beginPath()
    ctx.ellipse(r * 0.34, -r * 0.88, r * 0.3, r * 0.15, -0.4, 0, Math.PI * 2)
    ctx.fill()
  } else if (color === 1) {
    // Sunlit Golden Pear / Starburst Gem
    ctx.beginPath()
    ctx.moveTo(0, -r * 1.05)
    ctx.bezierCurveTo(r * 0.52, -r * 0.95, r * 0.48, -r * 0.35, r * 0.82, r * 0.15)
    ctx.bezierCurveTo(r * 1.02, r * 0.65, r * 0.55, r * 1.02, 0, r * 1.02)
    ctx.bezierCurveTo(-r * 0.55, r * 1.02, -r * 1.02, r * 0.65, -r * 0.82, r * 0.15)
    ctx.bezierCurveTo(-r * 0.48, -r * 0.35, -r * 0.52, -r * 0.95, 0, -r * 1.05)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  } else if (color === 2) {
    // Lush Emerald Garden Leaf
    ctx.beginPath()
    ctx.moveTo(r * 0.95, -r * 0.92)
    ctx.bezierCurveTo(-r * 0.1, -r * 0.95, -r * 0.98, -r * 0.1, -r * 0.88, r * 0.85)
    ctx.bezierCurveTo(r * 0.15, r * 0.95, r * 0.98, r * 0.15, r * 0.95, -r * 0.92)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.shadowColor = 'transparent'
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'
    ctx.lineWidth = Math.max(1.3, size * 0.032)
    ctx.beginPath()
    ctx.moveTo(-r * 0.65, r * 0.62)
    ctx.lineTo(r * 0.55, -r * 0.55)
    ctx.stroke()
  } else if (color === 3) {
    // Crystal Dewdrop
    ctx.beginPath()
    ctx.moveTo(0, -r * 1.08)
    ctx.bezierCurveTo(r * 0.85, -r * 0.1, r * 0.98, r * 0.88, 0, r * 0.98)
    ctx.bezierCurveTo(-r * 0.98, r * 0.88, -r * 0.85, -r * 0.1, 0, -r * 1.08)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  } else if (color === 4) {
    // 5-Petal Garden Blossom
    ctx.beginPath()
    for (let i = 0; i < 5; i++) {
      const ang = (i * Math.PI * 2) / 5 - Math.PI / 2
      const px = Math.cos(ang) * r * 0.55
      const py = Math.sin(ang) * r * 0.55
      ctx.moveTo(px + r * 0.48, py)
      ctx.arc(px, py, r * 0.48, 0, Math.PI * 2)
    }
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.fillStyle = '#fde047'
    ctx.beginPath()
    ctx.arc(0, 0, r * 0.34, 0, Math.PI * 2)
    ctx.fill()
  } else {
    // Warm Chestnut Acorn / Hex Gem
    ctx.beginPath()
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3 - Math.PI / 6
      const px = Math.cos(ang) * r
      const py = Math.sin(ang) * r
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }

  // Glossy specular highlight on every piece
  ctx.shadowColor = 'transparent'
  ctx.fillStyle = 'rgba(255, 255, 255, 0.42)'
  ctx.beginPath()
  ctx.ellipse(-r * 0.28, -r * 0.28, r * 0.24, r * 0.13, -0.55, 0, Math.PI * 2)
  ctx.fill()

  ctx.restore()
}

function drawBooster(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  booster: BoosterType,
  nowMs: number,
  scale = 1,
) {
  const pulse = 1 + Math.sin(nowMs * 0.008) * 0.045
  const r = size * 0.38 * scale * pulse

  ctx.save()
  ctx.translate(cx, cy)

  if (booster === 'firecracker') {
    ctx.shadowColor = 'rgba(249, 115, 22, 0.8)'
    ctx.shadowBlur = 10
    ctx.rotate(-0.28)
    drawRoundedRect(ctx, -r * 0.42, -r * 0.72, r * 0.84, r * 1.48, r * 0.28)
    ctx.fillStyle = '#ef4444'
    ctx.fill()
    ctx.strokeStyle = '#fef08a'
    ctx.lineWidth = 2
    ctx.stroke()
    // Gold diagonal stripes
    ctx.strokeStyle = '#fde047'
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.moveTo(-r * 0.38, -r * 0.2)
    ctx.lineTo(r * 0.38, r * 0.15)
    ctx.moveTo(-r * 0.38, r * 0.25)
    ctx.lineTo(r * 0.38, r * 0.6)
    ctx.stroke()
    // Flickering spark
    const sparkR = r * (0.2 + Math.sin(nowMs * 0.03) * 0.07)
    ctx.fillStyle = '#fef08a'
    ctx.beginPath()
    ctx.arc(0, -r * 0.95, sparkR, 0, Math.PI * 2)
    ctx.fill()
  } else if (booster === 'bomb') {
    ctx.shadowColor = 'rgba(245, 158, 11, 0.8)'
    ctx.shadowBlur = 12
    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, r * 0.1, r)
    grad.addColorStop(0, '#64748b')
    grad.addColorStop(0.5, '#1e293b')
    grad.addColorStop(1, '#020617')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(0, r * 0.12, r * 0.84, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#f59e0b'
    ctx.lineWidth = 2
    ctx.stroke()
    // Fuse & live spark
    ctx.strokeStyle = '#fbbf24'
    ctx.lineWidth = 2.4
    ctx.beginPath()
    ctx.moveTo(r * 0.2, -r * 0.68)
    ctx.quadraticCurveTo(r * 0.55, -r * 1.05, r * 0.8, -r * 0.85)
    ctx.stroke()
    ctx.fillStyle = '#fef08a'
    ctx.beginPath()
    ctx.arc(r * 0.82, -r * 0.85, r * (0.22 + Math.sin(nowMs * 0.035) * 0.08), 0, Math.PI * 2)
    ctx.fill()
  } else if (booster === 'dynamite') {
    ctx.shadowColor = 'rgba(239, 68, 68, 0.85)'
    ctx.shadowBlur = 12
    for (const dx of [-r * 0.52, 0, r * 0.52]) {
      drawRoundedRect(ctx, dx - r * 0.24, -r * 0.72, r * 0.48, r * 1.5, r * 0.14)
      ctx.fillStyle = dx === 0 ? '#ef4444' : '#dc2626'
      ctx.fill()
      ctx.strokeStyle = '#fca5a5'
      ctx.lineWidth = 1.2
      ctx.stroke()
    }
    drawRoundedRect(ctx, -r * 0.82, -r * 0.18, r * 1.64, r * 0.36, r * 0.1)
    ctx.fillStyle = '#0f172a'
    ctx.fill()
    ctx.strokeStyle = '#fbbf24'
    ctx.lineWidth = 1.5
    ctx.stroke()
    ctx.fillStyle = '#fde047'
    ctx.beginPath()
    ctx.arc(0, -r * 0.96, r * (0.24 + Math.sin(nowMs * 0.04) * 0.08), 0, Math.PI * 2)
    ctx.fill()
  } else if (booster === 'tnt') {
    ctx.shadowColor = 'rgba(245, 158, 11, 0.95)'
    ctx.shadowBlur = 14
    drawRoundedRect(ctx, -r * 0.88, -r * 0.88, r * 1.76, r * 1.76, r * 0.34)
    ctx.fillStyle = '#92400e'
    ctx.fill()
    ctx.strokeStyle = '#fbbf24'
    ctx.lineWidth = 2.2
    ctx.stroke()
    ctx.fillStyle = '#dc2626'
    ctx.fillRect(-r * 0.82, -r * 0.34, r * 1.64, r * 0.68)
    ctx.fillStyle = '#fef08a'
    ctx.font = `900 ${Math.round(r * 0.68)}px sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('TNT', 0, r * 0.02)
  } else {
    // Swirling Rainbow Blast Orb
    ctx.shadowColor = 'rgba(168, 85, 247, 0.95)'
    ctx.shadowBlur = 16
    ctx.rotate(nowMs * 0.0025)
    const grad = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r)
    grad.addColorStop(0, '#ffffff')
    grad.addColorStop(0.28, '#fde047')
    grad.addColorStop(0.55, '#ec4899')
    grad.addColorStop(0.8, '#6366f1')
    grad.addColorStop(1, '#06b6d4')
    ctx.fillStyle = grad
    ctx.beginPath()
    ctx.arc(0, 0, r * 0.92, 0, Math.PI * 2)
    ctx.fill()
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 2
    ctx.stroke()
    // 4-point star shimmer
    ctx.fillStyle = 'rgba(255,255,255,0.9)'
    ctx.beginPath()
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI) / 4
      const rad = i % 2 === 0 ? r * 0.72 : r * 0.22
      const px = Math.cos(ang) * rad
      const py = Math.sin(ang) * rad
      if (i === 0) ctx.moveTo(px, py)
      else ctx.lineTo(px, py)
    }
    ctx.closePath()
    ctx.fill()
  }

  ctx.restore()
}

// ---------------------------------------------------------------------------
// Main 60fps Canvas Component
// ---------------------------------------------------------------------------

export function Match3Canvas({
  board,
  theme,
  hintPair,
  onWaveUpdate,
  onMoveComplete,
  onSound,
}: Match3CanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  // Keep latest props in refs so the 60fps rAF loop never restarts unnecessarily
  const boardRef = useRef<BoardState>(board)
  const themeRef = useRef<ThemeId>(theme)
  const hintRef = useRef<[Coord, Coord] | null>(hintPair)
  const onWaveRef = useRef(onWaveUpdate)
  const onCompleteRef = useRef(onMoveComplete)
  const onSoundRef = useRef(onSound)

  boardRef.current = board
  themeRef.current = theme
  hintRef.current = hintPair
  onWaveRef.current = onWaveUpdate
  onCompleteRef.current = onMoveComplete
  onSoundRef.current = onSound

  // Live animation & interaction state (purely in refs for zero React re-renders per frame!)
  const animRef = useRef<AnimState>({ kind: 'idle' })
  const dragRef = useRef<DragState | null>(null)
  const selectedRef = useRef<Coord | null>(null)
  const particlesRef = useRef<Particle[]>([])
  const shockwavesRef = useRef<Shockwave[]>([])
  const boltsRef = useRef<LightningBolt[]>([])
  const textsRef = useRef<FloatingText[]>([])
  const shakeRef = useRef<number>(0)
  const sizeRef = useRef<number>(480)

  // Reset animations cleanly when board seed/level/mode changes
  useEffect(() => {
    animRef.current = { kind: 'idle' }
    dragRef.current = null
    selectedRef.current = null
  }, [board.config.seed, board.config.levelNumber, board.config.mode])

  // Track responsive square canvas size with crisp HiDPI scaling
  useEffect(() => {
    const el = containerRef.current
    const canvas = canvasRef.current
    if (!el || !canvas) return

    const updateSize = () => {
      const rect = el.getBoundingClientRect()
      const cssSize = Math.max(240, Math.floor(rect.width))
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      sizeRef.current = cssSize
      canvas.width = Math.floor(cssSize * dpr)
      canvas.height = Math.floor(cssSize * dpr)
      canvas.style.width = `${cssSize}px`
      canvas.style.height = `${cssSize}px`
    }

    updateSize()
    const ro = new ResizeObserver(updateSize)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Build smooth drop tweens between gridBeforePop and gridAfterDrop using stable Cell.uid!
  const buildDropTweens = (before: Cell[][], after: Cell[][]): DropTween[] => {
    const prevPos = new Map<number, { row: number; col: number }>()
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        const cell = before[r]![c]!
        if (cell.active && (cell.color !== null || cell.booster !== null)) {
          prevPos.set(cell.uid, { row: r, col: c })
        }
      }
    }

    const tweens: DropTween[] = []
    for (let c = 0; c < BOARD_SIZE; c++) {
      let spawnOffset = 0
      for (let r = BOARD_SIZE - 1; r >= 0; r--) {
        const cell = after[r]![c]!
        if (!cell.active || cell.crate > 0) continue
        if (cell.color === null && cell.booster === null) continue
        const old = prevPos.get(cell.uid)
        if (old) {
          tweens.push({ uid: cell.uid, fromRow: old.row, toRow: r, col: c, cell })
        } else {
          spawnOffset++
          tweens.push({ uid: cell.uid, fromRow: -spawnOffset, toRow: r, col: c, cell })
        }
      }
    }
    return tweens
  }

  // Spawn rich particles, shockwaves, lightning arcs & floating text for a wave
  const spawnWaveEffects = (step: ResolutionStep, cellSize: number, pad: number) => {
    const palette = CANVAS_THEMES[themeRef.current].colors
    const cxOf = (col: number) => pad + (col + 0.5) * cellSize
    const cyOf = (row: number) => pad + (row + 0.5) * cellSize

    // 1. Colored gem pop bursts
    for (const pt of step.cleared) {
      const cell = step.gridBeforePop[pt.row]?.[pt.col]
      const x = cxOf(pt.col)
      const y = cyOf(pt.row)
      const colHex =
        cell?.color !== null && cell?.color !== undefined
          ? palette[cell.color]?.main || '#fbbf24'
          : '#fef08a'
      for (let i = 0; i < 6; i++) {
        const ang = Math.random() * Math.PI * 2
        const spd = 1.6 + Math.random() * 3.6
        particlesRef.current.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 1.2,
          size: cellSize * (0.09 + Math.random() * 0.08),
          color: colHex,
          alpha: 1,
          life: 0,
          maxLife: 320 + Math.random() * 200,
          shape: 'shard',
          rotation: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 0.25,
          gravity: 0.14,
        })
      }
    }

    // 2. Wooden crate splinters
    for (const pt of step.damagedCrates) {
      const x = cxOf(pt.col)
      const y = cyOf(pt.row)
      for (let i = 0; i < 8; i++) {
        const ang = Math.random() * Math.PI * 2
        const spd = 2 + Math.random() * 3.8
        particlesRef.current.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 2.2,
          size: cellSize * 0.13,
          color: i % 2 === 0 ? '#b45309' : '#fde68a',
          alpha: 1,
          life: 0,
          maxLife: 420 + Math.random() * 180,
          shape: 'splinter',
          rotation: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 0.35,
          gravity: 0.22,
        })
      }
    }

    // 3. Ice crystal shards
    for (const pt of step.brokenIce) {
      const x = cxOf(pt.col)
      const y = cyOf(pt.row)
      for (let i = 0; i < 7; i++) {
        const ang = Math.random() * Math.PI * 2
        const spd = 1.8 + Math.random() * 3.2
        particlesRef.current.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 1.5,
          size: cellSize * 0.11,
          color: i % 2 === 0 ? '#bae6fd' : '#ffffff',
          alpha: 1,
          life: 0,
          maxLife: 380 + Math.random() * 150,
          shape: 'shard',
          rotation: Math.random() * Math.PI,
          vRot: (Math.random() - 0.5) * 0.3,
          gravity: 0.16,
        })
      }
    }

    // 4. Gardenscapes Booster Explosions, Shockwaves & Rainbow Lightning Arcs
    let hadBlast = false
    let hadRainbow = false
    for (const blast of step.blasts) {
      hadBlast = true
      const bx = cxOf(blast.center.col)
      const by = cyOf(blast.center.row)

      if (blast.booster === 'rainbow') {
        hadRainbow = true
        shakeRef.current = Math.max(shakeRef.current, 7)
        shockwavesRef.current.push({
          x: bx,
          y: by,
          radius: cellSize * 0.2,
          maxRadius: cellSize * 4.5,
          color: '#e879f9',
          life: 0,
          maxLife: 420,
          lineWidth: 5,
        })
        for (const target of blast.affected) {
          boltsRef.current.push({
            x1: bx,
            y1: by,
            x2: cxOf(target.col),
            y2: cyOf(target.row),
            color: '#f0abfc',
            life: 0,
            maxLife: 280,
          })
        }
      } else {
        const mult =
          blast.booster === 'firecracker'
            ? 1.6
            : blast.booster === 'bomb'
              ? 2.6
              : blast.booster === 'dynamite'
                ? 3.6
                : 4.8
        shakeRef.current = Math.max(shakeRef.current, mult * 2.1)
        shockwavesRef.current.push({
          x: bx,
          y: by,
          radius: cellSize * 0.25,
          maxRadius: cellSize * mult,
          color: blast.booster === 'firecracker' ? '#fb923c' : '#fbbf24',
          life: 0,
          maxLife: 340,
          lineWidth: blast.booster === 'tnt' ? 6 : 4,
        })
        const sparkCount = blast.booster === 'firecracker' ? 16 : blast.booster === 'bomb' ? 26 : 40
        for (let i = 0; i < sparkCount; i++) {
          const ang = (i / sparkCount) * Math.PI * 2 + Math.random() * 0.2
          const spd = (2.2 + Math.random() * 4.8) * (mult * 0.45)
          particlesRef.current.push({
            x: bx,
            y: by,
            vx: Math.cos(ang) * spd,
            vy: Math.sin(ang) * spd,
            size: cellSize * (0.08 + Math.random() * 0.08),
            color: i % 3 === 0 ? '#fef08a' : i % 3 === 1 ? '#fb923c' : '#ef4444',
            alpha: 1,
            life: 0,
            maxLife: 360 + Math.random() * 220,
            shape: 'spark',
            rotation: ang,
            vRot: 0,
            gravity: 0.08,
          })
        }
      }
    }

    // 5. Floating Score & Combo Popup
    if (step.cleared.length > 0) {
      let sumX = 0
      let sumY = 0
      for (const pt of step.cleared) {
        sumX += cxOf(pt.col)
        sumY += cyOf(pt.row)
      }
      const avgX = sumX / step.cleared.length
      const avgY = sumY / step.cleared.length

      textsRef.current.push({
        x: avgX,
        y: avgY,
        text: `+${step.scoreDelta}`,
        color: '#fef08a',
        life: 0,
        maxLife: 780,
        scale: step.combo >= 2 ? 1.25 : 1,
      })

      if (step.rainbowSpawnedAt) {
        textsRef.current.push({
          x: cxOf(step.rainbowSpawnedAt.col),
          y: cyOf(step.rainbowSpawnedAt.row) - cellSize * 0.4,
          text: '✨ RAINBOW BLAST!',
          color: '#f0abfc',
          life: 0,
          maxLife: 1100,
          scale: 1.3,
        })
      } else if (step.combo >= 2) {
        textsRef.current.push({
          x: avgX,
          y: avgY - cellSize * 0.55,
          text: step.combo >= 3 ? `🔥 ${step.combo}× CASCADE!` : '✨ 2× COMBO!',
          color: '#fbbf24',
          life: 0,
          maxLife: 920,
          scale: 1.2,
        })
      }
    }

    if (hadRainbow) onSoundRef.current('rainbow', step.combo)
    else if (hadBlast) onSoundRef.current('blast', step.combo)
    else onSoundRef.current('match', step.combo)
  }

  // Trigger a player swap or tap-booster with full choreography
  const triggerAction = (a: Coord, b: Coord) => {
    if (animRef.current.kind !== 'idle') return
    const cur = boardRef.current
    if (cur.status !== 'playing') return

    const isTapBooster = a.row === b.row && a.col === b.col
    if (!isTapBooster && !isValidSwap(cur.grid, a, b)) {
      onSoundRef.current('invalid')
      animRef.current = { kind: 'bouncing', a, b, startTime: performance.now(), duration: 240 }
      selectedRef.current = null
      return
    }

    const res = executePlayerMove(cur, a, b)
    if (!res.valid || res.steps.length === 0) {
      onSoundRef.current('invalid')
      selectedRef.current = null
      return
    }

    selectedRef.current = null
    onSoundRef.current('swap')

    if (isTapBooster) {
      animRef.current = {
        kind: 'popping',
        stepIdx: 0,
        startTime: performance.now(),
        duration: 210,
        steps: res.steps,
        finalState: res.nextState,
        spawnedEffects: false,
      }
    } else {
      animRef.current = {
        kind: 'swapping',
        a,
        b,
        startTime: performance.now(),
        duration: 135,
        steps: res.steps,
        finalState: res.nextState,
      }
    }
  }

  // Pointer / Touch Coordinate Helper
  const coordFromPointer = (clientX: number, clientY: number): Coord | null => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const pad = 8
    const cellSize = (rect.width - pad * 2) / BOARD_SIZE
    const col = Math.floor((clientX - rect.left - pad) / cellSize)
    const row = Math.floor((clientY - rect.top - pad) / cellSize)
    if (row < 0 || row >= BOARD_SIZE || col < 0 || col >= BOARD_SIZE) return null
    return { row, col }
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (animRef.current.kind !== 'idle' || boardRef.current.status !== 'playing') return
    const pt = coordFromPointer(e.clientX, e.clientY)
    if (!pt) return
    const cell = boardRef.current.grid[pt.row]?.[pt.col]
    if (!canInteractCell(cell)) return
    ;(e.target as HTMLCanvasElement).setPointerCapture(e.pointerId)
    dragRef.current = {
      cell: pt,
      startX: e.clientX,
      startY: e.clientY,
      curX: e.clientX,
      curY: e.clientY,
      axis: null,
      target: null,
      progress: 0,
    }
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current
    if (!d) return
    d.curX = e.clientX
    d.curY = e.clientY
    const dx = d.curX - d.startX
    const dy = d.curY - d.startY
    const cellSize = (sizeRef.current - 16) / BOARD_SIZE

    if (Math.hypot(dx, dy) < 6) {
      d.axis = null
      d.target = null
      d.progress = 0
      return
    }

    if (Math.abs(dx) >= Math.abs(dy)) {
      d.axis = 'x'
      const dir = dx > 0 ? 1 : -1
      const tc = d.cell.col + dir
      const targetCell = boardRef.current.grid[d.cell.row]?.[tc]
      if (tc >= 0 && tc < BOARD_SIZE && canInteractCell(targetCell)) {
        d.target = { row: d.cell.row, col: tc }
        d.progress = Math.min(1, Math.abs(dx) / cellSize)
      } else {
        d.target = null
        d.progress = Math.min(0.22, Math.abs(dx) / cellSize)
      }
    } else {
      d.axis = 'y'
      const dir = dy > 0 ? 1 : -1
      const tr = d.cell.row + dir
      const targetCell = boardRef.current.grid[tr]?.[d.cell.col]
      if (tr >= 0 && tr < BOARD_SIZE && canInteractCell(targetCell)) {
        d.target = { row: tr, col: d.cell.col }
        d.progress = Math.min(1, Math.abs(dy) / cellSize)
      } else {
        d.target = null
        d.progress = Math.min(0.22, Math.abs(dy) / cellSize)
      }
    }
  }

  const handlePointerUp = () => {
    const d = dragRef.current
    dragRef.current = null
    if (!d) return

    // Dragged past 35% of a cell into an adjacent tile -> execute swap immediately!
    if (d.target && d.progress >= 0.35) {
      triggerAction(d.cell, d.target)
      return
    }

    // Otherwise treat as a tap / click!
    const clicked = d.cell
    const cellObj = boardRef.current.grid[clicked.row]?.[clicked.col]
    const prevSel = selectedRef.current

    if (!prevSel) {
      if (cellObj?.booster) {
        triggerAction(clicked, clicked)
      } else {
        selectedRef.current = clicked
      }
      return
    }

    if (prevSel.row === clicked.row && prevSel.col === clicked.col) {
      selectedRef.current = null
      return
    }

    if (isAdjacent(prevSel, clicked)) {
      triggerAction(prevSel, clicked)
    } else if (cellObj?.booster) {
      triggerAction(clicked, clicked)
    } else {
      selectedRef.current = clicked
    }
  }

  // 60fps Master Render Loop
  useEffect(() => {
    let rafId = 0
    let lastTime = performance.now()

    const render = (now: number) => {
      const dt = Math.min(48, now - lastTime)
      lastTime = now

      const canvas = canvasRef.current
      if (!canvas) {
        rafId = requestAnimationFrame(render)
        return
      }
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        rafId = requestAnimationFrame(render)
        return
      }

      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const cssSize = sizeRef.current
      const pad = 8
      const cellSize = (cssSize - pad * 2) / BOARD_SIZE
      const themeId = themeRef.current
      const tMeta = CANVAS_THEMES[themeId]

      // Advance choreography state machine
      const anim = animRef.current
      if (anim.kind === 'bouncing') {
        if (now - anim.startTime >= anim.duration) {
          animRef.current = { kind: 'idle' }
        }
      } else if (anim.kind === 'swapping') {
        if (now - anim.startTime >= anim.duration) {
          animRef.current = {
            kind: 'popping',
            stepIdx: 0,
            startTime: now,
            duration: 210,
            steps: anim.steps,
            finalState: anim.finalState,
            spawnedEffects: false,
          }
        }
      } else if (anim.kind === 'popping') {
        const step = anim.steps[anim.stepIdx]!
        if (!anim.spawnedEffects) {
          anim.spawnedEffects = true
          spawnWaveEffects(step, cellSize, pad)
          onWaveRef.current({
            score: step.scoreAfter,
            rainbowCharge: step.rainbowChargeAfter,
            objectives: step.objectivesAfter,
            movesLeft: anim.finalState.movesLeft,
          })
        }
        if (now - anim.startTime >= anim.duration) {
          const tweens = buildDropTweens(step.gridBeforePop, step.gridAfterDrop)
          animRef.current = {
            kind: 'dropping',
            stepIdx: anim.stepIdx,
            startTime: now,
            duration: 255,
            steps: anim.steps,
            finalState: anim.finalState,
            tweens,
          }
        }
      } else if (anim.kind === 'dropping') {
        if (now - anim.startTime >= anim.duration) {
          const nextIdx = anim.stepIdx + 1
          if (nextIdx < anim.steps.length) {
            animRef.current = {
              kind: 'popping',
              stepIdx: nextIdx,
              startTime: now,
              duration: 210,
              steps: anim.steps,
              finalState: anim.finalState,
              spawnedEffects: false,
            }
          } else {
            const doneState = anim.finalState
            animRef.current = { kind: 'idle' }
            if (doneState.status === 'won') onSoundRef.current('win')
            onCompleteRef.current(doneState)
          }
        }
      }

      // Micro screen-shake decay
      let shakeX = 0
      let shakeY = 0
      if (shakeRef.current > 0.2) {
        shakeX = (Math.random() - 0.5) * shakeRef.current * 2
        shakeY = (Math.random() - 0.5) * shakeRef.current * 2
        shakeRef.current *= Math.pow(0.84, dt / 16)
      } else {
        shakeRef.current = 0
      }

      ctx.save()
      ctx.scale(dpr, dpr)
      ctx.fillStyle = tMeta.frameBg
      ctx.fillRect(0, 0, cssSize, cssSize)
      ctx.translate(shakeX, shakeY)

      // Determine active grid for background & obstacles
      const curAnim = animRef.current
      const displayGrid =
        curAnim.kind === 'popping'
          ? curAnim.steps[curAnim.stepIdx]!.gridBeforePop
          : curAnim.kind === 'dropping'
            ? curAnim.steps[curAnim.stepIdx]!.gridAfterDrop
            : boardRef.current.grid

      // 1. Draw sculpted 9x9 courtyard cells
      for (let r = 0; r < BOARD_SIZE; r++) {
        for (let c = 0; c < BOARD_SIZE; c++) {
          const cell = displayGrid[r]![c]!
          if (!cell.active) continue
          const x = pad + c * cellSize + 1.5
          const y = pad + r * cellSize + 1.5
          const w = cellSize - 3
          drawRoundedRect(ctx, x, y, w, w, cellSize * 0.16)
          ctx.fillStyle = (r + c) % 2 === 0 ? tMeta.cellLight : tMeta.cellDark
          ctx.fill()
          ctx.strokeStyle = tMeta.cellBorder
          ctx.lineWidth = 1
          ctx.stroke()
        }
      }

      // Selection & Hint highlights
      const sel = selectedRef.current
      if (sel && curAnim.kind === 'idle') {
        const x = pad + sel.col * cellSize + 2
        const y = pad + sel.row * cellSize + 2
        drawRoundedRect(ctx, x, y, cellSize - 4, cellSize - 4, cellSize * 0.16)
        ctx.strokeStyle = '#fbbf24'
        ctx.lineWidth = 2.5
        ctx.stroke()
      }
      const hint = hintRef.current
      if (hint && curAnim.kind === 'idle') {
        const pulse = 0.5 + Math.sin(now * 0.01) * 0.45
        ctx.strokeStyle = `rgba(52, 211, 153, ${pulse})`
        ctx.lineWidth = 2.6
        for (const pt of hint) {
          drawRoundedRect(
            ctx,
            pad + pt.col * cellSize + 2,
            pad + pt.row * cellSize + 2,
            cellSize - 4,
            cellSize - 4,
            cellSize * 0.16,
          )
          ctx.stroke()
        }
      }

      // 2. Draw pieces, boosters, crates & ice according to current animation phase
      const drawCellEntity = (cell: Cell, cx: number, cy: number, scale = 1) => {
        if (cell.crate > 0) {
          drawCrate(ctx, cx, cy, cellSize, cell.crate as 1 | 2)
        } else if (cell.booster) {
          drawBooster(ctx, cx, cy, cellSize, cell.booster, now, scale)
        } else if (cell.color !== null) {
          drawPiece(ctx, cx, cy, cellSize, cell.color, themeId, scale)
        }
        if (cell.ice > 0) {
          const s = cellSize * 0.88
          drawRoundedRect(ctx, cx - s / 2, cy - s / 2, s, s, cellSize * 0.14)
          ctx.fillStyle = 'rgba(186, 230, 253, 0.28)'
          ctx.fill()
          ctx.strokeStyle = 'rgba(224, 242, 254, 0.8)'
          ctx.lineWidth = 1.6
          ctx.stroke()
        }
      }

      if (curAnim.kind === 'dropping') {
        // Draw static crates first
        for (let r = 0; r < BOARD_SIZE; r++) {
          for (let c = 0; c < BOARD_SIZE; c++) {
            const cell = displayGrid[r]![c]!
            if (cell.active && cell.crate > 0) {
              drawCrate(ctx, pad + (c + 0.5) * cellSize, pad + (r + 0.5) * cellSize, cellSize, cell.crate as 1 | 2)
            }
          }
        }
        // Clip drops cleanly to board bounds so newly spawned tiles fall in smoothly from the top!
        ctx.save()
        ctx.beginPath()
        ctx.rect(pad, pad, cssSize - pad * 2, cssSize - pad * 2)
        ctx.clip()
        const t = Math.min(1, (now - curAnim.startTime) / curAnim.duration)
        const eased = easeOutBounce(t)
        for (const tw of curAnim.tweens) {
          const curRow = tw.fromRow + (tw.toRow - tw.fromRow) * eased
          const cx = pad + (tw.col + 0.5) * cellSize
          const cy = pad + (curRow + 0.5) * cellSize
          drawCellEntity(tw.cell, cx, cy, 1)
        }
        ctx.restore()
      } else if (curAnim.kind === 'popping') {
        const step = curAnim.steps[curAnim.stepIdx]!
        const t = Math.min(1, (now - curAnim.startTime) / curAnim.duration)
        const clearedSet = new Set(step.cleared.map((p) => `${p.row},${p.col}`))
        for (let r = 0; r < BOARD_SIZE; r++) {
          for (let c = 0; c < BOARD_SIZE; c++) {
            const cell = displayGrid[r]![c]!
            if (!cell.active) continue
            const cx = pad + (c + 0.5) * cellSize
            const cy = pad + (r + 0.5) * cellSize
            if (clearedSet.has(`${r},${c}`) && cell.crate === 0) {
              // Scale up then vanish cleanly
              const popScale = t < 0.35 ? 1 + t * 0.7 : Math.max(0, 1.24 - (t - 0.35) * 1.9)
              if (popScale > 0.05) {
                ctx.save()
                ctx.globalAlpha = Math.max(0, 1 - t)
                drawCellEntity(cell, cx, cy, popScale)
                ctx.restore()
              }
            } else {
              drawCellEntity(cell, cx, cy, 1)
            }
          }
        }
      } else {
        // Idle, Live Dragging, Swapping, or Bouncing
        const d = dragRef.current
        let swapA: Coord | null = null
        let swapB: Coord | null = null
        let swapT = 0

        if (curAnim.kind === 'swapping') {
          swapA = curAnim.a
          swapB = curAnim.b
          swapT = easeOutCubic(Math.min(1, (now - curAnim.startTime) / curAnim.duration))
        } else if (curAnim.kind === 'bouncing') {
          swapA = curAnim.a
          swapB = curAnim.b
          const rawT = Math.min(1, (now - curAnim.startTime) / curAnim.duration)
          // Slide 45% toward neighbor then spring back cleanly!
          swapT = Math.sin(rawT * Math.PI) * 0.45
        } else if (d && d.target) {
          swapA = d.cell
          swapB = d.target
          swapT = d.progress
        }

        const isSwapA = (r: number, c: number) => swapA && swapA.row === r && swapA.col === c
        const isSwapB = (r: number, c: number) => swapB && swapB.row === r && swapB.col === c

        // Draw non-moving tiles first so dragged/swapped tiles render crisp on top
        for (let r = 0; r < BOARD_SIZE; r++) {
          for (let c = 0; c < BOARD_SIZE; c++) {
            const cell = displayGrid[r]![c]!
            if (!cell.active || isSwapA(r, c) || isSwapB(r, c)) continue
            const cx = pad + (c + 0.5) * cellSize
            const cy = pad + (r + 0.5) * cellSize
            const isDraggingSolo = d && !d.target && d.cell.row === r && d.cell.col === c
            if (isDraggingSolo) {
              const offsetX = d.axis === 'x' ? Math.sign(d.curX - d.startX) * d.progress * cellSize : 0
              const offsetY = d.axis === 'y' ? Math.sign(d.curY - d.startY) * d.progress * cellSize : 0
              drawCellEntity(cell, cx + offsetX, cy + offsetY, 1.12)
            } else {
              drawCellEntity(cell, cx, cy, sel && sel.row === r && sel.col === c ? 1.08 : 1)
            }
          }
        }

        // Draw swapping/dragging pair on top
        if (swapA && swapB) {
          const cellA = displayGrid[swapA.row]![swapA.col]!
          const cellB = displayGrid[swapB.row]![swapB.col]!
          const ax = pad + (swapA.col + 0.5) * cellSize
          const ay = pad + (swapA.row + 0.5) * cellSize
          const bx = pad + (swapB.col + 0.5) * cellSize
          const by = pad + (swapB.row + 0.5) * cellSize
          drawCellEntity(cellB, bx + (ax - bx) * swapT, by + (ay - by) * swapT, 1)
          drawCellEntity(cellA, ax + (bx - ax) * swapT, ay + (by - ay) * swapT, 1.12)
        }
      }

      // 3. Draw Shockwave Rings
      for (let i = shockwavesRef.current.length - 1; i >= 0; i--) {
        const sw = shockwavesRef.current[i]!
        sw.life += dt
        if (sw.life >= sw.maxLife) {
          shockwavesRef.current.splice(i, 1)
          continue
        }
        const p = sw.life / sw.maxLife
        sw.radius = sw.maxRadius * easeOutCubic(p)
        ctx.save()
        ctx.globalAlpha = 1 - p
        ctx.strokeStyle = sw.color
        ctx.lineWidth = sw.lineWidth * (1 - p * 0.6)
        ctx.beginPath()
        ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }

      // 4. Draw Rainbow Blast Prismatic Lightning Bolts
      for (let i = boltsRef.current.length - 1; i >= 0; i--) {
        const bolt = boltsRef.current[i]!
        bolt.life += dt
        if (bolt.life >= bolt.maxLife) {
          boltsRef.current.splice(i, 1)
          continue
        }
        const alpha = 1 - bolt.life / bolt.maxLife
        ctx.save()
        ctx.globalAlpha = alpha
        ctx.strokeStyle = bolt.color
        ctx.shadowColor = '#e879f9'
        ctx.shadowBlur = 10
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.moveTo(bolt.x1, bolt.y1)
        const midX = (bolt.x1 + bolt.x2) / 2 + (Math.random() - 0.5) * 18
        const midY = (bolt.y1 + bolt.y2) / 2 + (Math.random() - 0.5) * 18
        ctx.lineTo(midX, midY)
        ctx.lineTo(bolt.x2, bolt.y2)
        ctx.stroke()
        ctx.restore()
      }

      // 5. Draw Particles (Gem Shards, Sparks, Wood Splinters, Ice Crystals)
      for (let i = particlesRef.current.length - 1; i >= 0; i--) {
        const pt = particlesRef.current[i]!
        pt.life += dt
        if (pt.life >= pt.maxLife) {
          particlesRef.current.splice(i, 1)
          continue
        }
        const stepScale = dt / 16
        pt.x += pt.vx * stepScale
        pt.y += pt.vy * stepScale
        pt.vy += pt.gravity * stepScale
        pt.rotation += pt.vRot * stepScale
        const alpha = 1 - pt.life / pt.maxLife

        ctx.save()
        ctx.globalAlpha = alpha
        ctx.translate(pt.x, pt.y)
        ctx.rotate(pt.rotation)
        ctx.fillStyle = pt.color
        if (pt.shape === 'splinter') {
          ctx.fillRect(-pt.size, -pt.size * 0.35, pt.size * 2, pt.size * 0.7)
        } else if (pt.shape === 'shard') {
          ctx.beginPath()
          ctx.moveTo(0, -pt.size)
          ctx.lineTo(pt.size * 0.8, pt.size * 0.6)
          ctx.lineTo(-pt.size * 0.8, pt.size * 0.6)
          ctx.closePath()
          ctx.fill()
        } else {
          ctx.beginPath()
          ctx.arc(0, 0, pt.size, 0, Math.PI * 2)
          ctx.fill()
        }
        ctx.restore()
      }

      // 6. Draw Floating Score & Combo Popups
      for (let i = textsRef.current.length - 1; i >= 0; i--) {
        const ft = textsRef.current[i]!
        ft.life += dt
        if (ft.life >= ft.maxLife) {
          textsRef.current.splice(i, 1)
          continue
        }
        const p = ft.life / ft.maxLife
        const yOff = -p * 34
        ctx.save()
        ctx.globalAlpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3
        ctx.font = `800 ${Math.round(cellSize * 0.34 * ft.scale)}px system-ui, sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.strokeStyle = 'rgba(0,0,0,0.85)'
        ctx.lineWidth = 3.5
        ctx.strokeText(ft.text, ft.x, ft.y + yOff)
        ctx.fillStyle = ft.color
        ctx.fillText(ft.text, ft.x, ft.y + yOff)
        ctx.restore()
      }

      ctx.restore()
      rafId = requestAnimationFrame(render)
    }

    rafId = requestAnimationFrame(render)
    return () => cancelAnimationFrame(rafId)
  }, [])

  return (
    <div ref={containerRef} className="relative aspect-square w-full overflow-hidden rounded-2xl border-2 border-amber-500/35 shadow-2xl">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          dragRef.current = null
        }}
        className="block h-full w-full cursor-grab active:cursor-grabbing"
        style={{ touchAction: 'none' }}
      />
    </div>
  )
}
