import { describe, it, expect } from 'vitest'
import {
  BOARD_SIZE,
  createInitialBoard,
  executePlayerMove,
  findHintMove,
  findMatchGroups,
  generateLevelConfig,
  getBoosterBlastCoords,
  hasAnyValidMove,
} from '@/lib/games/gardenscapesEngine'

describe('Gardenscapes Fair Match-3 Engine', () => {
  it('generates deterministic, provably fair boards with zero pre-matches and valid moves', () => {
    const cfg1 = generateLevelConfig(1, 'levels')
    const cfg2 = generateLevelConfig(1, 'levels')
    expect(cfg1.seed).toBe(cfg2.seed)
    expect(cfg1.seedLabel).toBe(cfg2.seedLabel)

    const b1 = createInitialBoard(cfg1)
    const b2 = createInitialBoard(cfg2)
    expect(b1.grid.length).toBe(BOARD_SIZE)
    expect(b1.grid[0]!.length).toBe(BOARD_SIZE)
    expect(findMatchGroups(b1.grid).length).toBe(0)
    expect(hasAnyValidMove(b1.grid)).toBe(true)

    // Determinism check: identical seeds yield identical starting tiles
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        expect(b1.grid[r]![c]!.color).toBe(b2.grid[r]![c]!.color)
        expect(b1.grid[r]![c]!.crate).toBe(b2.grid[r]![c]!.crate)
      }
    }
  })

  it('produces identical daily challenge seeds for the same date', () => {
    const d1 = generateLevelConfig(1, 'daily', '2026-11-30')
    const d2 = generateLevelConfig(99, 'daily', '2026-11-30')
    const d3 = generateLevelConfig(1, 'daily', '2026-12-01')
    expect(d1.seed).toBe(d2.seed)
    expect(d1.seed).not.toBe(d3.seed)
  })

  it('promotes 4/5/6/7+ matches along the exact Gardenscapes power-up ladder', () => {
    const cfg = generateLevelConfig(1, 'endless')
    const board = createInitialBoard(cfg)
    // Clear grid to a controlled board without accidental matches (row 0 never has color 0)
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        board.grid[r]![c]!.crate = 0
        board.grid[r]![c]!.ice = 0
        board.grid[r]![c]!.booster = null
        board.grid[r]![c]!.color = (1 + ((r * 2 + c) % 4)) as 1 | 2 | 3 | 4
      }
    }

    // 4-in-a-row -> firecracker
    for (let c = 0; c < 4; c++) board.grid[0]![c]!.color = 0
    const g4 = findMatchGroups(board.grid)
    expect(g4.some((g) => g.spawnBooster === 'firecracker')).toBe(true)

    // 5-in-a-row -> bomb
    board.grid[0]![4]!.color = 0
    const g5 = findMatchGroups(board.grid)
    expect(g5.some((g) => g.spawnBooster === 'bomb')).toBe(true)

    // 6-in-a-row -> dynamite
    board.grid[0]![5]!.color = 0
    const g6 = findMatchGroups(board.grid)
    expect(g6.some((g) => g.spawnBooster === 'dynamite')).toBe(true)

    // 7-in-a-row -> tnt
    board.grid[0]![6]!.color = 0
    const g7 = findMatchGroups(board.grid)
    expect(g7.some((g) => g.spawnBooster === 'tnt')).toBe(true)
  })

  it('computes accurate blast footprints for Firecracker (+), Bomb, Dynamite, TNT, and Rainbow', () => {
    const board = createInitialBoard(generateLevelConfig(1, 'endless'))
    const center = { row: 4, col: 4 }

    const fc = getBoosterBlastCoords(board.grid, center, 'firecracker')
    expect(fc.length).toBe(5) // center + N/S/E/W

    const bomb = getBoosterBlastCoords(board.grid, center, 'bomb')
    const dyn = getBoosterBlastCoords(board.grid, center, 'dynamite')
    const tnt = getBoosterBlastCoords(board.grid, center, 'tnt')
    expect(bomb.length).toBeGreaterThan(fc.length)
    expect(dyn.length).toBeGreaterThan(bomb.length)
    expect(tnt.length).toBeGreaterThan(dyn.length)

    // Rainbow + Rainbow wipes all 81 active tiles
    const wipe = getBoosterBlastCoords(board.grid, center, 'rainbow', null)
    expect(wipe.length).toBe(81)
  })

  it('executes valid moves, awards score, and supports tap-to-detonate boosters charging Rainbow Blast', () => {
    const board = createInitialBoard(generateLevelConfig(1, 'levels'))
    const hint = findHintMove(board.grid)
    expect(hint).not.toBeNull()

    const moveRes = executePlayerMove(board, hint![0], hint![1])
    expect(moveRes.valid).toBe(true)
    expect(moveRes.steps.length).toBeGreaterThan(0)
    expect(moveRes.nextState.score).toBeGreaterThan(0)
    expect(moveRes.nextState.movesLeft).toBe(board.movesLeft - 1)

    // Place a TNT barrel and tap it directly -> charges Rainbow Blast by 75%
    const testBoard = { ...moveRes.nextState, rainbowCharge: 40 }
    testBoard.grid[4]![4]!.crate = 0
    testBoard.grid[4]![4]!.color = null
    testBoard.grid[4]![4]!.booster = 'tnt'

    const blastRes = executePlayerMove(testBoard, { row: 4, col: 4 }, { row: 4, col: 4 })
    expect(blastRes.valid).toBe(true)
    expect(blastRes.steps[0]!.blasts.length).toBeGreaterThan(0)
    // 40 + 75 = 115 >= 100 -> Rainbow Blast spawned and meter wrapped!
    expect(blastRes.steps[0]!.rainbowSpawnedAt).not.toBeNull()
  })
})
