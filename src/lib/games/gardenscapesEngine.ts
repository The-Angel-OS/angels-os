/**
 * Angel OS — Constitutional Fair Match-3 Engine (Gardenscapes-Class Mechanics)
 *
 * Pure TypeScript, zero DOM / zero Payload imports — runs identically in:
 *   - Spaces Arcade Applet (`AppletBar`)
 *   - CMS Page Blocks & `/arcade` standalone route
 *   - Nimue Android Companion (WebView / PWA / offline-ready)
 *
 * Article II (Anti-Demonic Safeguards):
 *   - Provably fair deterministic seeded PRNG (`mulberry32`) — zero dynamic
 *     rigging, zero engagement-throttled drought cycles, zero lives timers.
 *   - Guaranteed no accidental pre-matches on spawn and free auto-shuffle on
 *     deadlock without costing a move.
 *
 * Gardenscapes Power-Up Ladder:
 *   - 4-match               -> Firecracker  (1-tile '+' cross blast N/S/E/W)
 *   - 5-match (line or L/T) -> Bomb         (2-tile blast radius)
 *   - 6-match               -> Dynamite     (3-tile blast radius)
 *   - 7+ match              -> TNT Barrel   (4-tile mega-blast)
 *   - Detonating boosters charges the Rainbow Blast meter (100% spawns a
 *     Rainbow Blast orb; swap with any piece to clear that color, or swap
 *     Rainbow + Rainbow to wipe the entire board!).
 */

export const BOARD_SIZE = 9

export type PieceColor = 0 | 1 | 2 | 3 | 4 | 5

export type BoosterType = 'firecracker' | 'bomb' | 'dynamite' | 'tnt' | 'rainbow'

export type GameMode = 'levels' | 'daily' | 'endless'

export type ThemeId = 'garden' | 'clearwater' | 'starfleet' | 'old_world'

export interface Cell {
  row: number
  col: number
  /** False for sculpted corner cutouts / holes (Gardenscapes board shapes). */
  active: boolean
  /** Standard colored piece (null when empty or when cell holds a booster/crate). */
  color: PieceColor | null
  /** Special Gardenscapes power-up sitting in this cell. */
  booster: BoosterType | null
  /** Wooden crate layers (0 = none, 1 = cracked crate, 2 = reinforced crate). Blocks piece. */
  crate: 0 | 1 | 2
  /** Ice overlay layers (0 = none, 1 = frosted). Piece inside can be matched to break ice. */
  ice: 0 | 1
  /** Stable unique ID for smooth React drop/swap animations. */
  uid: number
}

export interface LevelObjective {
  kind: 'crates' | 'ice' | 'color' | 'score'
  label: string
  color?: PieceColor
  target: number
  current: number
}

export interface LevelConfig {
  levelNumber: number
  title: string
  seed: number
  seedLabel: string
  mode: GameMode
  colorCount: 5 | 6
  maxMoves: number
  objectives: LevelObjective[]
  /** 9x9 boolean mask (true = playable cell, false = sculpted cutout). */
  mask: boolean[][]
}

export interface BoardState {
  grid: Cell[][]
  config: LevelConfig
  movesLeft: number
  score: number
  combo: number
  /** 0..100 Rainbow Blast charge meter; >= 100 spawns a Rainbow Blast on the board. */
  rainbowCharge: number
  objectives: LevelObjective[]
  status: 'playing' | 'won' | 'lost'
  rngState: number
  nextUid: number
}

export interface Coord {
  row: number
  col: number
}

export interface MatchGroup {
  cells: Coord[]
  color: PieceColor
  spawnBooster: BoosterType | null
  spawnAt: Coord
}

export interface BlastEvent {
  center: Coord
  booster: BoosterType
  affected: Coord[]
}

export interface ResolutionStep {
  cleared: Coord[]
  blasts: BlastEvent[]
  spawnedBoosters: Array<{ at: Coord; booster: BoosterType }>
  damagedCrates: Coord[]
  brokenIce: Coord[]
  scoreDelta: number
  combo: number
  rainbowSpawnedAt: Coord | null
  /** Snapshot right before clearing/popping this wave (for Canvas pop/blast animation). */
  gridBeforePop: Cell[][]
  /** Snapshot right after gravity + refill for this wave (for Canvas bounce-drop tweening). */
  gridAfterDrop: Cell[][]
  /** Running totals after this wave so the HUD ticks up wave-by-wave! */
  scoreAfter: number
  rainbowChargeAfter: number
  objectivesAfter: LevelObjective[]
}

// ---------------------------------------------------------------------------
// Deterministic Seeded PRNG (mulberry32) — Provably Fair, Zero Rigging
// ---------------------------------------------------------------------------

export function hashSeedString(input: string): number {
  let h = 2166136261 >>> 0
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) || 1
}

export function nextRand(state: number): { value: number; nextState: number } {
  let t = (state + 0x6d2b79f5) | 0
  const nextState = t
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296
  return { value, nextState }
}

export function formatSeedCode(seed: number): string {
  return (seed >>> 0).toString(36).toUpperCase().padStart(6, '0').slice(0, 6)
}

// ---------------------------------------------------------------------------
// Sculpted 9x9 Gardenscapes Board Shapes
// ---------------------------------------------------------------------------

const BOARD_SHAPES: Array<{ name: string; buildMask: () => boolean[][] }> = [
  {
    name: 'Open Sanctuary',
    buildMask: () => Array.from({ length: 9 }, () => Array(9).fill(true)),
  },
  {
    name: 'Rounded Courtyard',
    buildMask: () =>
      Array.from({ length: 9 }, (_, r) =>
        Array.from({ length: 9 }, (_, c) => {
          const corner =
            (r === 0 || r === 8) && (c === 0 || c === 8)
          return !corner
        }),
      ),
  },
  {
    name: 'Grand Pavilion',
    buildMask: () =>
      Array.from({ length: 9 }, (_, r) =>
        Array.from({ length: 9 }, (_, c) => {
          const dist = Math.abs(r - 4) + Math.abs(c - 4)
          return dist <= 6
        }),
      ),
  },
  {
    name: 'Twin Gardens',
    buildMask: () =>
      Array.from({ length: 9 }, (_, r) =>
        Array.from({ length: 9 }, (_, c) => {
          if ((r === 0 || r === 8) && c === 4) return false
          if (r === 4 && (c === 0 || c === 8)) return false
          return true
        }),
      ),
  },
  {
    name: 'Fountain Plaza',
    buildMask: () =>
      Array.from({ length: 9 }, (_, r) =>
        Array.from({ length: 9 }, (_, c) => {
          if (r === 4 && c === 4) return false
          const corner = (r === 0 || r === 8) && (c === 0 || c === 8)
          return !corner
        }),
      ),
  },
]

// ---------------------------------------------------------------------------
// Procedural Fair Level & Daily Challenge Generator
// ---------------------------------------------------------------------------

export function generateLevelConfig(
  levelNumber: number,
  mode: GameMode = 'levels',
  dailyDateKey?: string,
): LevelConfig {
  const safeLevel = Math.max(1, Math.floor(levelNumber))
  const seedInput =
    mode === 'daily'
      ? `angel-os:daily:${dailyDateKey || new Date().toISOString().slice(0, 10)}`
      : mode === 'endless'
        ? `angel-os:endless:${safeLevel}`
        : `angel-os:level:${safeLevel}`
  const seed = hashSeedString(seedInput)
  const shapeIdx = mode === 'endless' ? 0 : (safeLevel - 1) % BOARD_SHAPES.length
  const shape = BOARD_SHAPES[shapeIdx]!
  const mask = shape.buildMask()

  // Gentle, honest scaling: 5 colors early (high combo joy!), 6 colors on deeper levels
  const colorCount: 5 | 6 = mode === 'endless' ? 5 : safeLevel >= 5 && safeLevel % 2 === 1 ? 6 : 5

  if (mode === 'endless') {
    return {
      levelNumber: safeLevel,
      title: 'Endless Zen Garden',
      seed,
      seedLabel: formatSeedCode(seed),
      mode,
      colorCount,
      maxMoves: 999,
      objectives: [{ kind: 'score', label: 'Zen Score', target: 50000, current: 0 }],
      mask,
    }
  }

  const maxMoves = mode === 'daily' ? 26 : Math.max(20, Math.min(32, 24 + (safeLevel % 5) * 2))
  const crateTarget = mode === 'daily' ? 12 : Math.min(18, 6 + safeLevel * 2)
  const iceTarget = mode === 'daily' ? 10 : safeLevel >= 2 ? Math.min(14, 4 + safeLevel) : 0
  const targetColor = ((seed >>> 3) % colorCount) as PieceColor
  const colorTarget = mode === 'daily' ? 28 : 20 + Math.min(24, safeLevel * 2)

  const objectives: LevelObjective[] = []
  if (crateTarget > 0) {
    objectives.push({ kind: 'crates', label: 'Crates', target: crateTarget, current: 0 })
  }
  if (iceTarget > 0) {
    objectives.push({ kind: 'ice', label: 'Ice', target: iceTarget, current: 0 })
  }
  if (objectives.length < 2 || safeLevel % 3 === 0 || mode === 'daily') {
    objectives.push({
      kind: 'color',
      label: 'Gems',
      color: targetColor,
      target: colorTarget,
      current: 0,
    })
  }

  return {
    levelNumber: safeLevel,
    title:
      mode === 'daily'
        ? `Daily Challenge · ${dailyDateKey || new Date().toISOString().slice(0, 10)}`
        : `Level ${safeLevel} · ${shape.name}`,
    seed,
    seedLabel: formatSeedCode(seed),
    mode,
    colorCount,
    maxMoves,
    objectives,
    mask,
  }
}

export function createInitialBoard(config: LevelConfig): BoardState {
  let rngState = config.seed
  let nextUid = 1

  const grid: Cell[][] = Array.from({ length: BOARD_SIZE }, (_, row) =>
    Array.from({ length: BOARD_SIZE }, (_, col) => ({
      row,
      col,
      active: Boolean(config.mask[row]?.[col]),
      color: null,
      booster: null,
      crate: 0,
      ice: 0,
      uid: nextUid++,
    })),
  )

  // Place symmetric crates in the lower/middle rows so early moves feel satisfying
  const crateObj = config.objectives.find((o) => o.kind === 'crates')
  const desiredCrates = crateObj?.target ?? 0
  if (desiredCrates > 0) {
    const candidates: Coord[] = []
    for (let r = 3; r <= 7; r++) {
      for (let c = 1; c <= 7; c++) {
        if (grid[r]![c]!.active) candidates.push({ row: r, col: c })
      }
    }
    let placed = 0
    while (placed < desiredCrates && candidates.length > 0) {
      const r1 = nextRand(rngState)
      rngState = r1.nextState
      const idx = Math.floor(r1.value * candidates.length)
      const spot = candidates.splice(idx, 1)[0]!
      const cell = grid[spot.row]![spot.col]!
      const isReinforced = config.levelNumber >= 4 && placed % 4 === 0
      cell.crate = isReinforced ? 2 : 1
      placed++
    }
    if (crateObj) crateObj.target = placed
  }

  // Place ice overlays on non-crate active cells
  const iceObj = config.objectives.find((o) => o.kind === 'ice')
  const desiredIce = iceObj?.target ?? 0
  if (desiredIce > 0) {
    const iceCandidates: Coord[] = []
    for (let r = 2; r <= 7; r++) {
      for (let c = 1; c <= 7; c++) {
        const cell = grid[r]![c]!
        if (cell.active && cell.crate === 0) iceCandidates.push({ row: r, col: c })
      }
    }
    let placedIce = 0
    while (placedIce < desiredIce && iceCandidates.length > 0) {
      const r1 = nextRand(rngState)
      rngState = r1.nextState
      const idx = Math.floor(r1.value * iceCandidates.length)
      const spot = iceCandidates.splice(idx, 1)[0]!
      grid[spot.row]![spot.col]!.ice = 1
      placedIce++
    }
    if (iceObj) iceObj.target = placedIce
  }

  // Fill all active non-crate cells with colored pieces guaranteeing ZERO initial matches
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = grid[r]![c]!
      if (!cell.active || cell.crate > 0) continue

      const forbidden = new Set<number>()
      if (c >= 2 && grid[r]![c - 1]!.color !== null && grid[r]![c - 1]!.color === grid[r]![c - 2]!.color) {
        forbidden.add(grid[r]![c - 1]!.color!)
      }
      if (r >= 2 && grid[r - 1]![c]!.color !== null && grid[r - 1]![c]!.color === grid[r - 2]![c]!.color) {
        forbidden.add(grid[r - 1]![c]!.color!)
      }

      const choices: PieceColor[] = []
      for (let colVal = 0; colVal < config.colorCount; colVal++) {
        if (!forbidden.has(colVal)) choices.push(colVal as PieceColor)
      }
      const r1 = nextRand(rngState)
      rngState = r1.nextState
      cell.color = choices[Math.floor(r1.value * choices.length)] ?? 0
    }
  }

  const state: BoardState = {
    grid,
    config,
    movesLeft: config.maxMoves,
    score: 0,
    combo: 0,
    rainbowCharge: 0,
    objectives: config.objectives.map((o) => ({ ...o, current: 0 })),
    status: 'playing',
    rngState,
    nextUid,
  }

  // Guarantee at least one valid move right out of the gate
  if (!hasAnyValidMove(state.grid)) {
    return shuffleBoard(state)
  }
  return state
}

// ---------------------------------------------------------------------------
// Match Detection & Gardenscapes Power-Up Promotion
// ---------------------------------------------------------------------------

export function cloneGrid(grid: Cell[][]): Cell[][] {
  return grid.map((row) => row.map((cell) => ({ ...cell })))
}

export function isAdjacent(a: Coord, b: Coord): boolean {
  return Math.abs(a.row - b.row) + Math.abs(a.col - b.col) === 1
}

export function canInteractCell(cell: Cell | undefined): boolean {
  if (!cell || !cell.active || cell.crate > 0) return false
  return cell.color !== null || cell.booster !== null
}

/**
 * Finds all 3+ horizontal & vertical runs and merges overlapping runs of the
 * same color (L-shapes, T-shapes, crosses) into unified MatchGroups, promoting
 * them along the authentic Gardenscapes power-up ladder:
 *   4 -> Firecracker | 5 -> Bomb | 6 -> Dynamite | 7+ -> TNT Barrel
 */
export function findMatchGroups(grid: Cell[][], preferredAnchor?: Coord): MatchGroup[] {
  const runs: Array<{ color: PieceColor; cells: Coord[] }> = []

  // Horizontal runs
  for (let r = 0; r < BOARD_SIZE; r++) {
    let c = 0
    while (c < BOARD_SIZE) {
      const cell = grid[r]![c]!
      if (!cell.active || cell.crate > 0 || cell.color === null || cell.booster !== null) {
        c++
        continue
      }
      const color = cell.color
      const run: Coord[] = [{ row: r, col: c }]
      let k = c + 1
      while (k < BOARD_SIZE) {
        const next = grid[r]![k]!
        if (next.active && next.crate === 0 && next.booster === null && next.color === color) {
          run.push({ row: r, col: k })
          k++
        } else {
          break
        }
      }
      if (run.length >= 3) runs.push({ color, cells: run })
      c = k
    }
  }

  // Vertical runs
  for (let c = 0; c < BOARD_SIZE; c++) {
    let r = 0
    while (r < BOARD_SIZE) {
      const cell = grid[r]![c]!
      if (!cell.active || cell.crate > 0 || cell.color === null || cell.booster !== null) {
        r++
        continue
      }
      const color = cell.color
      const run: Coord[] = [{ row: r, col: c }]
      let k = r + 1
      while (k < BOARD_SIZE) {
        const next = grid[k]![c]!
        if (next.active && next.crate === 0 && next.booster === null && next.color === color) {
          run.push({ row: k, col: c })
          k++
        } else {
          break
        }
      }
      if (run.length >= 3) runs.push({ color, cells: run })
      r = k
    }
  }

  if (runs.length === 0) return []

  // Merge overlapping runs of the same color via BFS
  const visited = new Array(runs.length).fill(false)
  const groups: MatchGroup[] = []

  const keyOf = (pt: Coord) => `${pt.row},${pt.col}`

  for (let i = 0; i < runs.length; i++) {
    if (visited[i]) continue
    visited[i] = true
    const color = runs[i]!.color
    const mergedMap = new Map<string, Coord>()
    const queue = [i]

    while (queue.length > 0) {
      const curr = queue.shift()!
      for (const pt of runs[curr]!.cells) {
        mergedMap.set(keyOf(pt), pt)
      }
      for (let j = 0; j < runs.length; j++) {
        if (visited[j] || runs[j]!.color !== color) continue
        const overlaps = runs[j]!.cells.some((pt) => mergedMap.has(keyOf(pt)))
        if (overlaps) {
          visited[j] = true
          queue.push(j)
        }
      }
    }

    const cells = Array.from(mergedMap.values())
    const len = cells.length
    let spawnBooster: BoosterType | null = null
    if (len >= 7) spawnBooster = 'tnt'
    else if (len === 6) spawnBooster = 'dynamite'
    else if (len === 5) spawnBooster = 'bomb'
    else if (len === 4) spawnBooster = 'firecracker'

    // Spawn booster at the player's swapped tile if it's in the group, else center
    let spawnAt = cells[Math.floor(cells.length / 2)]!
    if (preferredAnchor) {
      const hit = cells.find(
        (pt) => pt.row === preferredAnchor.row && pt.col === preferredAnchor.col,
      )
      if (hit) spawnAt = hit
    }

    groups.push({ cells, color, spawnBooster, spawnAt })
  }

  return groups
}

// ---------------------------------------------------------------------------
// Gardenscapes Blast Geometries
// ---------------------------------------------------------------------------

export function getBoosterBlastCoords(
  grid: Cell[][],
  center: Coord,
  booster: BoosterType,
  targetColor?: PieceColor | null,
): Coord[] {
  const result: Coord[] = []
  const addIfActive = (r: number, c: number) => {
    if (r >= 0 && r < BOARD_SIZE && c >= 0 && c < BOARD_SIZE && grid[r]![c]!.active) {
      result.push({ row: r, col: c })
    }
  }

  if (booster === 'firecracker') {
    // Classic Gardenscapes Firecracker: '+' cross of radius 1
    addIfActive(center.row, center.col)
    addIfActive(center.row - 1, center.col)
    addIfActive(center.row + 1, center.col)
    addIfActive(center.row, center.col - 1)
    addIfActive(center.row, center.col + 1)
    return result
  }

  if (booster === 'bomb' || booster === 'dynamite' || booster === 'tnt') {
    const radius = booster === 'bomb' ? 2 : booster === 'dynamite' ? 3 : 4
    for (let r = center.row - radius; r <= center.row + radius; r++) {
      for (let c = center.col - radius; c <= center.col + radius; c++) {
        // Rounded diamond/circle blast footprint like Gardenscapes
        const dist = Math.hypot(r - center.row, c - center.col)
        if (dist <= radius + 0.35) {
          addIfActive(r, c)
        }
      }
    }
    return result
  }

  if (booster === 'rainbow') {
    if (targetColor === null || targetColor === undefined) {
      // Rainbow + Rainbow = wipe the ENTIRE active board!
      for (let r = 0; r < BOARD_SIZE; r++) {
        for (let c = 0; c < BOARD_SIZE; c++) {
          addIfActive(r, c)
        }
      }
      return result
    }
    addIfActive(center.row, center.col)
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        const cell = grid[r]![c]!
        if (cell.active && cell.crate === 0 && cell.color === targetColor) {
          result.push({ row: r, col: c })
        }
      }
    }
    return result
  }

  return result
}

const BOOSTER_CHARGE_GAIN: Record<BoosterType, number> = {
  firecracker: 20,
  bomb: 35,
  dynamite: 50,
  tnt: 75,
  rainbow: 0,
}

// ---------------------------------------------------------------------------
// Move Validation, Swap, Tap-to-Detonate & Full Cascade Resolver
// ---------------------------------------------------------------------------

export function isValidSwap(grid: Cell[][], a: Coord, b: Coord): boolean {
  if (!isAdjacent(a, b)) return false
  const cellA = grid[a.row]?.[a.col]
  const cellB = grid[b.row]?.[b.col]
  if (!canInteractCell(cellA) || !canInteractCell(cellB)) return false

  // Swapping ANY booster with a neighbor (or two boosters together) is always legal in Gardenscapes!
  if (cellA!.booster !== null || cellB!.booster !== null) return true

  if (cellA!.color === cellB!.color) return false

  const test = cloneGrid(grid)
  const tmpColor = test[a.row]![a.col]!.color
  test[a.row]![a.col]!.color = test[b.row]![b.col]!.color
  test[b.row]![b.col]!.color = tmpColor

  return findMatchGroups(test).length > 0
}

export function hasAnyValidMove(grid: Cell[][]): boolean {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = grid[r]![c]!
      if (!canInteractCell(cell)) continue
      if (cell.booster !== null) return true
      if (c + 1 < BOARD_SIZE && isValidSwap(grid, { row: r, col: c }, { row: r, col: c + 1 })) {
        return true
      }
      if (r + 1 < BOARD_SIZE && isValidSwap(grid, { row: r, col: c }, { row: r + 1, col: c })) {
        return true
      }
    }
  }
  return false
}

export function findHintMove(grid: Cell[][]): [Coord, Coord] | null {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = grid[r]![c]!
      if (!canInteractCell(cell)) continue
      if (cell.booster !== null) return [{ row: r, col: c }, { row: r, col: c }]
      if (c + 1 < BOARD_SIZE && isValidSwap(grid, { row: r, col: c }, { row: r, col: c + 1 })) {
        return [{ row: r, col: c }, { row: r, col: c + 1 }]
      }
      if (r + 1 < BOARD_SIZE && isValidSwap(grid, { row: r, col: c }, { row: r + 1, col: c })) {
        return [{ row: r, col: c }, { row: r + 1, col: c }]
      }
    }
  }
  return null
}

/** Free deadlock shuffle — rearranges colored pieces without costing a move. */
export function shuffleBoard(state: BoardState): BoardState {
  const grid = cloneGrid(state.grid)
  let rngState = state.rngState
  const spots: Coord[] = []
  const colors: PieceColor[] = []

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = grid[r]![c]!
      if (cell.active && cell.crate === 0 && cell.booster === null && cell.color !== null) {
        spots.push({ row: r, col: c })
        colors.push(cell.color)
      }
    }
  }

  for (let attempt = 0; attempt < 12; attempt++) {
    for (let i = colors.length - 1; i > 0; i--) {
      const r1 = nextRand(rngState)
      rngState = r1.nextState
      const j = Math.floor(r1.value * (i + 1))
      const tmp = colors[i]!
      colors[i] = colors[j]!
      colors[j] = tmp
    }
    for (let i = 0; i < spots.length; i++) {
      const pt = spots[i]!
      grid[pt.row]![pt.col]!.color = colors[i]!
    }
    if (findMatchGroups(grid).length === 0 && hasAnyValidMove(grid)) {
      return { ...state, grid, rngState }
    }
  }

  return { ...state, grid, rngState }
}

/**
 * Applies gravity (pieces fall straight down through active cells) and refills
 * top empty active cells using the deterministic PRNG.
 */
export function applyGravityAndRefill(state: BoardState): BoardState {
  const grid = cloneGrid(state.grid)
  let rngState = state.rngState
  let nextUid = state.nextUid

  for (let c = 0; c < BOARD_SIZE; c++) {
    // Process bottom-up within contiguous segments separated by crates/cutouts
    let writeRow = BOARD_SIZE - 1
    while (writeRow >= 0) {
      const target = grid[writeRow]![c]!
      if (!target.active || target.crate > 0) {
        writeRow--
        continue
      }
      if (target.color !== null || target.booster !== null) {
        writeRow--
        continue
      }

      // Find nearest falling piece above within the same unobstructed vertical column
      let srcRow = writeRow - 1
      let found = false
      while (srcRow >= 0) {
        const src = grid[srcRow]![c]!
        if (!src.active || src.crate > 0) {
          // Crates/holes block straight drop — stop searching above them
          break
        }
        if (src.color !== null || src.booster !== null) {
          target.color = src.color
          target.booster = src.booster
          target.uid = src.uid
          src.color = null
          src.booster = null
          found = true
          break
        }
        srcRow--
      }

      if (!found) {
        // Spawn a fresh fair piece from the top
        const r1 = nextRand(rngState)
        rngState = r1.nextState
        target.color = Math.floor(r1.value * state.config.colorCount) as PieceColor
        target.booster = null
        target.uid = nextUid++
      }
      writeRow--
    }
  }

  return { ...state, grid, rngState, nextUid }
}

function updateObjectiveProgress(
  objectives: LevelObjective[],
  counts: { crates: number; ice: number; colors: Map<PieceColor, number>; totalScore: number },
): LevelObjective[] {
  return objectives.map((obj) => {
    if (obj.kind === 'crates') {
      return { ...obj, current: Math.min(obj.target, obj.current + counts.crates) }
    }
    if (obj.kind === 'ice') {
      return { ...obj, current: Math.min(obj.target, obj.current + counts.ice) }
    }
    if (obj.kind === 'color' && obj.color !== undefined) {
      const gained = counts.colors.get(obj.color) ?? 0
      return { ...obj, current: Math.min(obj.target, obj.current + gained) }
    }
    if (obj.kind === 'score') {
      return { ...obj, current: Math.min(obj.target, counts.totalScore) }
    }
    return obj
  })
}

function checkWinLoss(state: BoardState): 'playing' | 'won' | 'lost' {
  if (state.config.mode === 'endless') return 'playing'
  const allMet = state.objectives.every((o) => o.current >= o.target)
  if (allMet) return 'won'
  if (state.movesLeft <= 0) return 'lost'
  return 'playing'
}

/**
 * Executes a single player action — either swapping `a` and `b`, OR tapping a
 * booster at `a` (when `b` equals `a`) — and resolves every cascade step cleanly.
 */
export function executePlayerMove(
  initialState: BoardState,
  a: Coord,
  b: Coord,
): { nextState: BoardState; steps: ResolutionStep[]; valid: boolean } {
  if (initialState.status !== 'playing') {
    return { nextState: initialState, steps: [], valid: false }
  }

  const isTapBooster = a.row === b.row && a.col === b.col
  const grid = cloneGrid(initialState.grid)
  const cellA = grid[a.row]?.[a.col]
  const cellB = grid[b.row]?.[b.col]

  if (isTapBooster) {
    if (!cellA || !canInteractCell(cellA) || cellA.booster === null) {
      return { nextState: initialState, steps: [], valid: false }
    }
  } else {
    if (!isValidSwap(grid, a, b)) {
      return { nextState: initialState, steps: [], valid: false }
    }
  }

  let state: BoardState = {
    ...initialState,
    grid,
    movesLeft:
      initialState.config.mode === 'endless'
        ? initialState.movesLeft
        : Math.max(0, initialState.movesLeft - 1),
    combo: 0,
  }

  const steps: ResolutionStep[] = []
  let initialTriggerBoosters: Array<{ at: Coord; booster: BoosterType; targetColor?: PieceColor | null }> = []

  if (isTapBooster) {
    // Tapping a Rainbow Blast picks the most frequent color on the board!
    let targetColor: PieceColor | null = null
    if (cellA!.booster === 'rainbow') {
      const freq = new Map<PieceColor, number>()
      for (const row of grid) {
        for (const c of row) {
          if (c.active && c.crate === 0 && c.color !== null) {
            freq.set(c.color, (freq.get(c.color) ?? 0) + 1)
          }
        }
      }
      let bestCount = -1
      for (const [colVal, cnt] of freq.entries()) {
        if (cnt > bestCount) {
          bestCount = cnt
          targetColor = colVal
        }
      }
    }
    initialTriggerBoosters.push({ at: a, booster: cellA!.booster!, targetColor })
  } else {
    // Swap the two cells' contents
    const tmpColor = cellA!.color
    const tmpBooster = cellA!.booster
    const tmpUid = cellA!.uid
    cellA!.color = cellB!.color
    cellA!.booster = cellB!.booster
    cellA!.uid = cellB!.uid
    cellB!.color = tmpColor
    cellB!.booster = tmpBooster
    cellB!.uid = tmpUid

    // Check booster swap combos (Gardenscapes signature!)
    if (cellA!.booster && cellB!.booster) {
      if (cellA!.booster === 'rainbow' || cellB!.booster === 'rainbow') {
        // Rainbow + Booster (or Rainbow + Rainbow) = massive board blast!
        initialTriggerBoosters.push({ at: b, booster: 'rainbow', targetColor: null })
      } else {
        // Two explosive boosters fuse into a stepped-up blast (Bomb -> Dynamite -> TNT)
        const order: BoosterType[] = ['firecracker', 'bomb', 'dynamite', 'tnt']
        const upgradedIdx = Math.min(
          order.length - 1,
          Math.max(order.indexOf(cellA!.booster), order.indexOf(cellB!.booster)) + 1,
        )
        cellA!.booster = null
        cellB!.booster = order[upgradedIdx]!
        initialTriggerBoosters.push({ at: b, booster: cellB!.booster })
      }
    } else if (cellA!.booster === 'rainbow' && cellB!.color !== null) {
      initialTriggerBoosters.push({ at: a, booster: 'rainbow', targetColor: cellB!.color })
    } else if (cellB!.booster === 'rainbow' && cellA!.color !== null) {
      initialTriggerBoosters.push({ at: b, booster: 'rainbow', targetColor: cellA!.color })
    } else {
      if (cellA!.booster) initialTriggerBoosters.push({ at: a, booster: cellA!.booster })
      if (cellB!.booster) initialTriggerBoosters.push({ at: b, booster: cellB!.booster })
    }
  }

  // Cascade loop (capped at 20 safety waves)
  for (let wave = 0; wave < 20; wave++) {
    const groups = wave === 0 && initialTriggerBoosters.length > 0
      ? []
      : findMatchGroups(state.grid, wave === 0 ? b : undefined)

    if (groups.length === 0 && initialTriggerBoosters.length === 0) break

    const gridBeforePop = cloneGrid(state.grid)
    const nextCombo = state.combo + 1
    const clearSet = new Map<string, Coord>()
    const damagedCrates: Coord[] = []
    const brokenIce: Coord[] = []
    const blasts: BlastEvent[] = []
    const spawnedBoosters: Array<{ at: Coord; booster: BoosterType }> = []
    const clearedColors = new Map<PieceColor, number>()
    let cratesClearedCount = 0
    let iceBrokenCount = 0
    let chargeGained = 0

    const keyOf = (pt: Coord) => `${pt.row},${pt.col}`

    // Queue of boosters to detonate (supports chain reactions when a blast hits another booster!)
    const boosterQueue = [...initialTriggerBoosters]
    initialTriggerBoosters = []
    const detonatedKeys = new Set<string>()

    // 1. Add matched cells & queue booster spawns
    const spawnMap = new Map<string, BoosterType>()
    for (const grp of groups) {
      for (const pt of grp.cells) {
        clearSet.set(keyOf(pt), pt)
      }
      if (grp.spawnBooster) {
        spawnMap.set(keyOf(grp.spawnAt), grp.spawnBooster)
        spawnedBoosters.push({ at: grp.spawnAt, booster: grp.spawnBooster })
      }
    }

    // 2. Process booster detonations + chain reactions
    while (boosterQueue.length > 0) {
      const trig = boosterQueue.shift()!
      const k = keyOf(trig.at)
      if (detonatedKeys.has(k)) continue
      detonatedKeys.add(k)

      const affected = getBoosterBlastCoords(state.grid, trig.at, trig.booster, trig.targetColor)
      blasts.push({ center: trig.at, booster: trig.booster, affected })
      chargeGained += BOOSTER_CHARGE_GAIN[trig.booster]

      for (const pt of affected) {
        const pk = keyOf(pt)
        clearSet.set(pk, pt)
        const targetCell = state.grid[pt.row]![pt.col]!
        if (targetCell.booster && !detonatedKeys.has(pk)) {
          boosterQueue.push({
            at: pt,
            booster: targetCell.booster,
            targetColor: targetCell.booster === 'rainbow' ? null : undefined,
          })
        }
      }
    }

    // 3. Damage crates adjacent to standard matches (and directly hit by blasts)
    const crateHitKeys = new Set<string>()
    for (const grp of groups) {
      for (const pt of grp.cells) {
        const neighbors = [
          { row: pt.row - 1, col: pt.col },
          { row: pt.row + 1, col: pt.col },
          { row: pt.row, col: pt.col - 1 },
          { row: pt.row, col: pt.col + 1 },
        ]
        for (const n of neighbors) {
          const nc = state.grid[n.row]?.[n.col]
          if (nc && nc.active && nc.crate > 0) {
            crateHitKeys.add(keyOf(n))
          }
        }
      }
    }
    for (const blast of blasts) {
      for (const pt of blast.affected) {
        const c = state.grid[pt.row]![pt.col]!
        if (c.active && c.crate > 0) crateHitKeys.add(keyOf(pt))
      }
    }

    for (const ck of crateHitKeys) {
      const [rStr, cStr] = ck.split(',')
      const r = Number(rStr)
      const c = Number(cStr)
      const cell = state.grid[r]![c]!
      if (cell.crate > 0) {
        cell.crate = (cell.crate - 1) as 0 | 1 | 2
        damagedCrates.push({ row: r, col: c })
        if (cell.crate === 0) cratesClearedCount++
      }
    }

    // 4. Clear matched/blasted cells, break ice, and spawn newly earned boosters
    for (const [k, pt] of clearSet.entries()) {
      const cell = state.grid[pt.row]![pt.col]!
      if (cell.crate > 0) continue
      if (cell.ice > 0) {
        cell.ice = 0
        iceBrokenCount++
        brokenIce.push(pt)
      }
      if (cell.color !== null) {
        clearedColors.set(cell.color, (clearedColors.get(cell.color) ?? 0) + 1)
      }

      const newBooster = spawnMap.get(k) ?? null
      if (newBooster) {
        cell.color = null
        cell.booster = newBooster
      } else {
        cell.color = null
        cell.booster = null
      }
    }

    // 5. Charge Rainbow Blast meter; at 100% spawn a Rainbow Blast orb on a random normal tile!
    let nextCharge = state.rainbowCharge + chargeGained
    let rainbowSpawnedAt: Coord | null = null
    if (nextCharge >= 100) {
      nextCharge -= 100
      const candidates: Coord[] = []
      for (let r = 0; r < BOARD_SIZE; r++) {
        for (let c = 0; c < BOARD_SIZE; c++) {
          const cell = state.grid[r]![c]!
          if (cell.active && cell.crate === 0 && cell.booster === null && cell.color !== null) {
            candidates.push({ row: r, col: c })
          }
        }
      }
      if (candidates.length > 0) {
        const r1 = nextRand(state.rngState)
        state = { ...state, rngState: r1.nextState }
        const pick = candidates[Math.floor(r1.value * candidates.length)]!
        state.grid[pick.row]![pick.col]!.color = null
        state.grid[pick.row]![pick.col]!.booster = 'rainbow'
        rainbowSpawnedAt = pick
      }
    }

    const scoreDelta =
      (clearSet.size * 60 + cratesClearedCount * 150 + iceBrokenCount * 120 + blasts.length * 180) *
      nextCombo
    const nextScore = state.score + scoreDelta
    const nextObjectives = updateObjectiveProgress(state.objectives, {
      crates: cratesClearedCount,
      ice: iceBrokenCount,
      colors: clearedColors,
      totalScore: nextScore,
    })

    state = applyGravityAndRefill({
      ...state,
      score: nextScore,
      combo: nextCombo,
      rainbowCharge: nextCharge,
      objectives: nextObjectives,
    })

    steps.push({
      cleared: Array.from(clearSet.values()),
      blasts,
      spawnedBoosters,
      damagedCrates,
      brokenIce,
      scoreDelta,
      combo: nextCombo,
      rainbowSpawnedAt,
      gridBeforePop,
      gridAfterDrop: cloneGrid(state.grid),
      scoreAfter: nextScore,
      rainbowChargeAfter: nextCharge,
      objectivesAfter: nextObjectives.map((o) => ({ ...o })),
    })
  }

  // Free deadlock auto-shuffle if still playing
  const status = checkWinLoss(state)
  state = { ...state, status }
  if (state.status === 'playing' && !hasAnyValidMove(state.grid)) {
    state = shuffleBoard(state)
  }

  return { nextState: state, steps, valid: true }
}
