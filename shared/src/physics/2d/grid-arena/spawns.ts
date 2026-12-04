import { gridCellIndex } from './coords.ts';
import {
  GRID_DIR,
  GRID_TERRAIN,
  type GridBoardOptions,
  type GridCellCoord,
  type GridSpawnPocket,
} from './types.ts';

export function gridCreateRng(seed: number): () => number {
  let state = seed >>> 0;
  if (state === 0) state = 0x6d2b79f5;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gridShuffle<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = items[i]!;
    items[i] = items[j]!;
    items[j] = tmp;
  }
  return items;
}

function oddMid(cells: number): number {
  const mid = (cells - 1) >> 1;
  return (mid & 1) === 1 ? mid : mid + 1;
}

/**
 * Return up to 8 corner + edge-midpoint spawn pockets, each with a 3-tile clear L-pocket.
 */
export function gridBuildSpawnPockets(
  cols: number,
  rows: number,
  playerCount: number,
): GridSpawnPocket[] {
  const maxCol = cols - 2;
  const maxRow = rows - 2;
  const midCol = oddMid(cols);
  const midRow = oddMid(rows);

  const topLeft: GridSpawnPocket = {
    col: 1,
    row: 1,
    facing: GRID_DIR.east,
    clearTiles: [{ col: 1, row: 1 }, { col: 2, row: 1 }, { col: 1, row: 2 }],
  };
  const bottomRight: GridSpawnPocket = {
    col: maxCol,
    row: maxRow,
    facing: GRID_DIR.west,
    clearTiles: [{ col: maxCol, row: maxRow }, { col: maxCol - 1, row: maxRow }, { col: maxCol, row: maxRow - 1 }],
  };
  const topRight: GridSpawnPocket = {
    col: maxCol,
    row: 1,
    facing: GRID_DIR.south,
    clearTiles: [{ col: maxCol, row: 1 }, { col: maxCol - 1, row: 1 }, { col: maxCol, row: 2 }],
  };
  const bottomLeft: GridSpawnPocket = {
    col: 1,
    row: maxRow,
    facing: GRID_DIR.north,
    clearTiles: [{ col: 1, row: maxRow }, { col: 2, row: maxRow }, { col: 1, row: maxRow - 1 }],
  };
  const topMid: GridSpawnPocket = {
    col: midCol,
    row: 1,
    facing: GRID_DIR.south,
    clearTiles: [{ col: midCol, row: 1 }, { col: midCol + 1, row: 1 }, { col: midCol, row: 2 }],
  };
  const bottomMid: GridSpawnPocket = {
    col: midCol,
    row: maxRow,
    facing: GRID_DIR.north,
    clearTiles: [{ col: midCol, row: maxRow }, { col: midCol - 1, row: maxRow }, { col: midCol, row: maxRow - 1 }],
  };
  const leftMid: GridSpawnPocket = {
    col: 1,
    row: midRow,
    facing: GRID_DIR.east,
    clearTiles: [{ col: 1, row: midRow }, { col: 1, row: midRow + 1 }, { col: 2, row: midRow }],
  };
  const rightMid: GridSpawnPocket = {
    col: maxCol,
    row: midRow,
    facing: GRID_DIR.west,
    clearTiles: [{ col: maxCol, row: midRow }, { col: maxCol, row: midRow - 1 }, { col: maxCol - 1, row: midRow }],
  };

  if (playerCount <= 2) return [topLeft, bottomRight];
  if (playerCount === 3) return [topLeft, topRight, bottomRight];
  if (playerCount === 4) return [topLeft, topRight, bottomRight, bottomLeft];
  if (playerCount === 5) return [topLeft, topRight, bottomRight, bottomLeft, topMid];
  if (playerCount === 6) return [topLeft, topRight, bottomRight, bottomLeft, topMid, bottomMid];
  if (playerCount === 7) return [topLeft, topRight, bottomRight, bottomLeft, topMid, bottomMid, leftMid];
  return [topLeft, topRight, bottomRight, bottomLeft, topMid, bottomMid, leftMid, rightMid];
}

export function gridDefaultIsPillar(col: number, row: number): boolean {
  return (col & 1) === 0 && (row & 1) === 0;
}

export function gridGenerateBoard(
  cols: number,
  rows: number,
  softDensity: number,
  pockets: readonly GridSpawnPocket[],
  seed: number,
  outTerrain: Uint8Array,
  options?: GridBoardOptions,
): void {
  const border = options?.border ?? true;
  const isPillar = options?.isPillar ?? gridDefaultIsPillar;
  const rng = gridCreateRng(seed);
  const protectedMask = new Uint8Array(cols * rows);
  for (const pocket of pockets) {
    for (const tile of pocket.clearTiles as readonly GridCellCoord[]) {
      if (tile.col >= 0 && tile.col < cols && tile.row >= 0 && tile.row < rows) {
        protectedMask[gridCellIndex(tile.col, tile.row, cols)] = 1;
      }
    }
  }

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const idx = gridCellIndex(col, row, cols);
      if (border && (col === 0 || col === cols - 1 || row === 0 || row === rows - 1)) {
        outTerrain[idx] = GRID_TERRAIN.hard;
      } else if (isPillar(col, row)) {
        outTerrain[idx] = GRID_TERRAIN.hard;
      } else if (protectedMask[idx] === 1) {
        outTerrain[idx] = GRID_TERRAIN.empty;
      } else {
        outTerrain[idx] = rng() < softDensity ? GRID_TERRAIN.soft : GRID_TERRAIN.empty;
      }
    }
  }
}
