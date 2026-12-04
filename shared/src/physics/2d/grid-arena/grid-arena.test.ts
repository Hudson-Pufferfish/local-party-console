import { describe, expect, test } from 'vitest';
import {
  GRID_DIR,
  GRID_TERRAIN,
  gridBuildSpawnPockets,
  gridCardinalNeighbour,
  gridCellIndex,
  gridCellToWorld,
  gridColOf,
  gridDefaultIsPillar,
  gridGenerateBoard,
  gridInBounds,
  gridIsSameLane,
  gridMoveAlongLane,
  gridPackAux,
  gridReadAuxPayload,
  gridReadAuxTerrain,
  gridRowOf,
  gridTileUnderPoint,
  gridUnpackAux,
  gridWalkRay,
  gridWorldToCell,
  type GridArenaConfig,
  type GridCellCoord,
  type GridLaneMoveOut,
} from './index.ts';

const CONFIG_13: GridArenaConfig = {
  cols: 13,
  rows: 13,
  cellSize: 800 / 13,
  halfArena: 400,
};

describe('grid-arena', () => {
  test('converts world coordinates to cell indices and back around arena center', () => {
    expect(gridWorldToCell(-400, 400, CONFIG_13.cellSize, 13)).toBe(0);
    expect(gridWorldToCell(0, 400, CONFIG_13.cellSize, 13)).toBe(6);
    expect(gridWorldToCell(399.9, 400, CONFIG_13.cellSize, 13)).toBe(12);
    // Clamps out-of-bounds and NaN world coordinates
    expect(gridWorldToCell(-999, 400, CONFIG_13.cellSize, 13)).toBe(0);
    expect(gridWorldToCell(999, 400, CONFIG_13.cellSize, 13)).toBe(12);
    expect(gridWorldToCell(Number.NaN, 400, CONFIG_13.cellSize, 13)).toBe(0);
    // Exact cell boundary between col 0 and col 1
    expect(gridWorldToCell(-400 + CONFIG_13.cellSize, 400, CONFIG_13.cellSize, 13)).toBe(1);

    expect(gridCellToWorld(6, 400, CONFIG_13.cellSize)).toBeCloseTo(0, 5);
    expect(gridCellIndex(3, 2, 13)).toBe(29);
    expect(gridColOf(29, 13)).toBe(3);
    expect(gridRowOf(29, 13)).toBe(2);
    expect(gridInBounds(0, 0, 13, 13)).toBe(true);
    expect(gridInBounds(13, 0, 13, 13)).toBe(false);

    const out: GridCellCoord = { col: 0, row: 0 };
    gridTileUnderPoint(0, 0, CONFIG_13, out);
    expect(out).toEqual({ col: 6, row: 6 });
  });

  test('computes cardinal neighbours and same-lane checks', () => {
    const out: GridCellCoord = { col: 0, row: 0 };
    expect(gridCardinalNeighbour(1, 1, GRID_DIR.east, 13, 13, out)).toBe(true);
    expect(out).toEqual({ col: 2, row: 1 });
    expect(gridCardinalNeighbour(0, 0, GRID_DIR.north, 13, 13, out)).toBe(false);

    expect(gridIsSameLane(1, 3, 5, 3)).toBe(true);
    expect(gridIsSameLane(1, 3, 1, 9)).toBe(true);
    expect(gridIsSameLane(1, 3, 2, 4)).toBe(false);
  });

  test('moves along lanes with corner assist and stops at blocked tiles', () => {
    const terrain = new Uint8Array(13 * 13);
    const pockets = gridBuildSpawnPockets(13, 13, 2);
    gridGenerateBoard(13, 13, 0, pockets, 42, terrain);

    const isBlocked = (col: number, row: number): boolean =>
      terrain[gridCellIndex(col, row, 13)] !== GRID_TERRAIN.empty;

    // Start at tile (1, 1) slightly offset in Y, press East -> should corner-assist toward row 1 center and advance X
    const startX = gridCellToWorld(1, 400, CONFIG_13.cellSize);
    const startY = gridCellToWorld(1, 400, CONFIG_13.cellSize) + 12;
    const out: GridLaneMoveOut = { x: startX, y: startY, facing: GRID_DIR.south, moved: false };
    gridMoveAlongLane(
      startX,
      startY,
      1,
      0,
      4 * CONFIG_13.cellSize,
      1 / 60,
      CONFIG_13,
      isBlocked,
      out,
    );
    expect(out.facing).toBe(GRID_DIR.east);
    expect(out.moved).toBe(true);
    expect(Math.abs(out.y - gridCellToWorld(1, 400, CONFIG_13.cellSize))).toBeLessThan(12);

    // Pressing North into outer wall at (1, 1) should not move past tile center
    const wallY = gridCellToWorld(1, 400, CONFIG_13.cellSize);
    gridMoveAlongLane(
      startX,
      wallY,
      0,
      -1,
      4 * CONFIG_13.cellSize,
      1 / 60,
      CONFIG_13,
      isBlocked,
      out,
    );
    expect(out.facing).toBe(GRID_DIR.north);
    expect(out.y).toBeGreaterThanOrEqual(wallY);
  });

  test('walks flame rays stopping on hard walls, soft blocks, and stoppers', () => {
    const terrain = new Uint8Array(13 * 13);
    const pockets = gridBuildSpawnPockets(13, 13, 2);
    gridGenerateBoard(13, 13, 0, pockets, 7, terrain);
    // Place soft block at (3, 1) and bomb stopper at (1, 3)
    terrain[gridCellIndex(3, 1, 13)] = GRID_TERRAIN.soft;

    const eastHits: Array<{ col: number; row: number; reason: string }> = [];
    gridWalkRay(
      1,
      1,
      GRID_DIR.east,
      5,
      13,
      13,
      (c, r) => terrain[gridCellIndex(c, r, 13)] as 0 | 1 | 2 | 3,
      () => false,
      (col, row, reason) => eastHits.push({ col, row, reason }),
    );
    expect(eastHits).toEqual([
      { col: 2, row: 1, reason: 'empty' },
      { col: 3, row: 1, reason: 'soft' },
    ]);

    const southHits: Array<{ col: number; row: number; reason: string }> = [];
    gridWalkRay(
      1,
      1,
      GRID_DIR.south,
      5,
      13,
      13,
      (c, r) => terrain[gridCellIndex(c, r, 13)] as 0 | 1 | 2 | 3,
      (c, r) => c === 1 && r === 3,
      (col, row, reason) => southHits.push({ col, row, reason }),
    );
    expect(southHits).toEqual([
      { col: 1, row: 2, reason: 'empty' },
      { col: 1, row: 3, reason: 'stopper' },
    ]);
  });

  test('generates deterministic boards with clear 3-tile L-shaped spawn pockets and packs auxState', () => {
    const pockets = gridBuildSpawnPockets(19, 19, 8);
    expect(pockets).toHaveLength(8);
    for (const p of pockets) {
      expect(p.clearTiles).toHaveLength(3);
    }

    const a = new Uint8Array(19 * 19);
    const b = new Uint8Array(19 * 19);
    gridGenerateBoard(19, 19, 0.5, pockets, 12345, a);
    gridGenerateBoard(19, 19, 0.5, pockets, 12345, b);
    expect(a).toEqual(b);

    // Every spawn pocket tile must remain empty
    for (const p of pockets) {
      for (const tile of p.clearTiles) {
        expect(a[gridCellIndex(tile.col, tile.row, 19)]).toBe(GRID_TERRAIN.empty);
      }
    }

    // Pack and unpack 2-byte and 1-byte auxState
    const payload = new Uint8Array(19 * 19);
    payload[20] = 0b0010_1101;
    const aux2 = new Uint8Array(19 * 19 * 2 + 8);
    aux2.fill(0xaa);
    gridPackAux(a, payload, aux2, 2, 0, 19 * 19);
    expect(gridReadAuxTerrain(aux2, 20, 2, 0)).toBe(a[20]);
    expect(gridReadAuxPayload(aux2, 20, 2, 0)).toBe(0b0010_1101);
    // Bytes past count * bytesPerCell stay untouched
    expect(aux2[19 * 19 * 2]).toBe(0xaa);

    const outT2 = new Uint8Array(19 * 19);
    const outP2 = new Uint8Array(19 * 19);
    gridUnpackAux(aux2, outT2, outP2, 2, 0, 19 * 19);
    expect(outT2[20]).toBe(a[20]);
    expect(outP2[20]).toBe(0b0010_1101);

    const aux1 = new Uint8Array(19 * 19);
    // Payload > 63 is masked to 6 bits and does not leak into terrain bits
    payload[20] = 0xff;
    gridPackAux(a, payload, aux1, 1, 0, 19 * 19);
    expect(gridReadAuxTerrain(aux1, 20, 1, 0)).toBe(a[20]);
    expect(gridReadAuxPayload(aux1, 20, 1, 0)).toBe(63);

    const outT1 = new Uint8Array(19 * 19);
    const outP1 = new Uint8Array(19 * 19);
    gridUnpackAux(aux1, outT1, outP1, 1, 0, 19 * 19);
    expect(outT1[20]).toBe(a[20]);
    expect(outP1[20]).toBe(63);

    // Different seed gives a different board
    const c = new Uint8Array(19 * 19);
    gridGenerateBoard(19, 19, 0.5, pockets, 54321, c);
    expect(c).not.toEqual(a);

    // Wall-free generation leaves zero hard tiles
    const wallFree = new Uint8Array(9 * 9);
    gridGenerateBoard(9, 9, 0, [], 1, wallFree, { border: false, isPillar: () => false });
    expect(wallFree.every((t) => t !== GRID_TERRAIN.hard)).toBe(true);
  });

  test('edge-middle spawn pockets are L-shaped and never overlap pillars', () => {
    for (const [size, count] of [[13, 3], [15, 5], [17, 7], [19, 8]] as const) {
      const pockets = gridBuildSpawnPockets(size, size, count);
      expect(pockets).toHaveLength(count);
      for (const p of pockets) {
        expect(p.clearTiles).toHaveLength(3);
        for (const tile of p.clearTiles) {
          expect(gridDefaultIsPillar(tile.col, tile.row)).toBe(false);
        }
        // An L-pocket has at least two tiles sharing neither row nor column
        const hasDiagonalPair = p.clearTiles.some((t1, i) =>
          p.clearTiles.some((t2, j) => i !== j && t1.col !== t2.col && t1.row !== t2.row),
        );
        expect(hasDiagonalPair).toBe(true);
      }
    }
  });

  test('falls back to minor axis on diagonal stick toward pillar and does not snap back past center', () => {
    const terrain = new Uint8Array(13 * 13);
    const pockets = gridBuildSpawnPockets(13, 13, 2);
    gridGenerateBoard(13, 13, 0, pockets, 42, terrain);
    let bombBlocked = false;
    const isBlocked = (col: number, row: number): boolean =>
      terrain[gridCellIndex(col, row, 13)] !== GRID_TERRAIN.empty
      || (bombBlocked && ((col === 3 && row === 1) || (col === 1 && row === 3) || (col === 1 && row === 1)));

    // Start at center of (2,1): east (3,1) is open, south (2,2) is a pillar
    const startX = gridCellToWorld(2, 400, CONFIG_13.cellSize);
    const startY = gridCellToWorld(1, 400, CONFIG_13.cellSize);
    const out: GridLaneMoveOut = { x: startX, y: startY, facing: GRID_DIR.east, moved: false };
    const rad = (54 * Math.PI) / 180;
    const ax = Math.cos(rad);
    const ay = Math.sin(rad);
    const speed = 4 * CONFIG_13.cellSize;
    for (let i = 0; i < 240; i += 1) {
      gridMoveAlongLane(out.x, out.y, ax, ay, speed, 1 / 120, CONFIG_13, isBlocked, out);
      expect(out.moved).toBe(true);
    }
    expect(out.x).toBeGreaterThanOrEqual(gridCellToWorld(3, 400, CONFIG_13.cellSize) - 1e-6);
    expect(out.y).toBeGreaterThan(gridCellToWorld(2, 400, CONFIG_13.cellSize));

    // Nearly cardinal stick (0.1, 1) into pillar at (2,2) stays still
    const stayOut: GridLaneMoveOut = { x: startX, y: startY, facing: GRID_DIR.east, moved: false };
    gridMoveAlongLane(startX, startY, 0.1, 1, speed, 1 / 120, CONFIG_13, isBlocked, stayOut);
    expect(stayOut.moved).toBe(false);

    // Walk east past center of (2,1), then drop a bomb on (3,1): must not snap back to center
    const pastCenterX = gridCellToWorld(2, 400, CONFIG_13.cellSize) + 20;
    bombBlocked = true;
    const snapOut: GridLaneMoveOut = { x: pastCenterX, y: startY, facing: GRID_DIR.east, moved: false };
    gridMoveAlongLane(pastCenterX, startY, 1, 0, speed, 1 / 120, CONFIG_13, isBlocked, snapOut);
    expect(Math.abs(snapOut.x - pastCenterX)).toBeLessThanOrEqual(speed / 120);
    expect(snapOut.x).toBe(pastCenterX);

    // Same snap-back rule on the vertical axis: south past center of (1,2), bomb on (1,3)
    const centerCol1X = gridCellToWorld(1, 400, CONFIG_13.cellSize);
    const centerRow2Y = gridCellToWorld(2, 400, CONFIG_13.cellSize);
    const snapSouth: GridLaneMoveOut = { x: centerCol1X, y: centerRow2Y + 20, facing: GRID_DIR.south, moved: false };
    gridMoveAlongLane(centerCol1X, centerRow2Y + 20, 0, 1, speed, 1 / 120, CONFIG_13, isBlocked, snapSouth);
    expect(Math.abs(snapSouth.y - (centerRow2Y + 20))).toBeLessThanOrEqual(speed / 120);
    expect(snapSouth.y).toBe(centerRow2Y + 20);

    // And north past center of (1,2), bomb on (1,1)
    const snapNorth: GridLaneMoveOut = { x: centerCol1X, y: centerRow2Y - 20, facing: GRID_DIR.north, moved: false };
    gridMoveAlongLane(centerCol1X, centerRow2Y - 20, 0, -1, speed, 1 / 120, CONFIG_13, isBlocked, snapNorth);
    expect(Math.abs(snapNorth.y - (centerRow2Y - 20))).toBeLessThanOrEqual(speed / 120);
    expect(snapNorth.y).toBe(centerRow2Y - 20);
  });
});
