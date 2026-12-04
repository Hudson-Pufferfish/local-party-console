import { gridInBounds } from './coords.ts';
import { GRID_DIR_DX, GRID_DIR_DY } from './lane-move.ts';
import { GRID_TERRAIN, type GridCardinalDir, type GridRayHitReason, type GridTerrain } from './types.ts';

export function gridWalkRay(
  originCol: number,
  originRow: number,
  dir: GridCardinalDir,
  range: number,
  cols: number,
  rows: number,
  getTerrain: (col: number, row: number) => GridTerrain,
  isStopper: ((col: number, row: number) => boolean) | null,
  onTile: (col: number, row: number, reason: GridRayHitReason) => void,
): void {
  const dx = GRID_DIR_DX[dir]!;
  const dy = GRID_DIR_DY[dir]!;
  for (let step = 1; step <= range; step += 1) {
    const col = originCol + dx * step;
    const row = originRow + dy * step;
    if (!gridInBounds(col, row, cols, rows)) return;
    const terrain = getTerrain(col, row);
    if (terrain === GRID_TERRAIN.hard || terrain === GRID_TERRAIN.closedWall) {
      return;
    }
    if (terrain === GRID_TERRAIN.soft) {
      onTile(col, row, 'soft');
      return;
    }
    if (isStopper !== null && isStopper(col, row)) {
      onTile(col, row, 'stopper');
      return;
    }
    onTile(col, row, 'empty');
  }
}

export function gridWalkCrossRays(
  originCol: number,
  originRow: number,
  range: number,
  cols: number,
  rows: number,
  getTerrain: (col: number, row: number) => GridTerrain,
  isStopper: ((col: number, row: number) => boolean) | null,
  onTile: (col: number, row: number, reason: GridRayHitReason) => void,
): void {
  for (let dir = 0 as GridCardinalDir; dir < 4; dir = (dir + 1) as GridCardinalDir) {
    gridWalkRay(originCol, originRow, dir, range, cols, rows, getTerrain, isStopper, onTile);
  }
}
