import { gridCellToWorld, gridInBounds, gridWorldToCell } from './coords.ts';
import {
  GRID_DIR,
  type GridArenaConfig,
  type GridCardinalDir,
  type GridCellCoord,
  type GridLaneMoveOut,
} from './types.ts';

export const GRID_DIR_DX = new Int8Array([0, 1, 0, -1]);
export const GRID_DIR_DY = new Int8Array([-1, 0, 1, 0]);

const DEFAULT_CORNER_ASSIST = 0.45;
const LANE_ALIGN_THRESHOLD = 0.35;

export function gridCardinalNeighbour(
  col: number,
  row: number,
  dir: GridCardinalDir,
  cols: number,
  rows: number,
  out: GridCellCoord,
): boolean {
  const nc = col + GRID_DIR_DX[dir]!;
  const nr = row + GRID_DIR_DY[dir]!;
  if (!gridInBounds(nc, nr, cols, rows)) return false;
  out.col = nc;
  out.row = nr;
  return true;
}

export function gridIsSameLane(colA: number, rowA: number, colB: number, rowB: number): boolean {
  return colA === colB || rowA === rowB;
}

export function gridDominantAxisDir(axisX: number, axisY: number): GridCardinalDir | -1 {
  const ax = Math.abs(axisX);
  const ay = Math.abs(axisY);
  if (ax === 0 && ay === 0) return GRID_DIR.none;
  if (ax >= ay) {
    return axisX > 0 ? GRID_DIR.east : GRID_DIR.west;
  }
  return axisY > 0 ? GRID_DIR.south : GRID_DIR.north;
}

function moveToward(current: number, target: number, maxDelta: number): number {
  const diff = target - current;
  if (Math.abs(diff) <= maxDelta) return target;
  return current + Math.sign(diff) * maxDelta;
}

/**
 * Advance a player along grid lanes with smooth corner assist around pillars.
 * Mutates `out` in place with zero heap allocations.
 */
export function gridMoveAlongLane(
  x: number,
  y: number,
  axisX: number,
  axisY: number,
  speed: number,
  dt: number,
  config: GridArenaConfig,
  isBlocked: (col: number, row: number, fromCol: number, fromRow: number) => boolean,
  out: GridLaneMoveOut,
  cornerAssistTolerance = DEFAULT_CORNER_ASSIST,
): void {
  const dir = gridDominantAxisDir(axisX, axisY);
  if (dir === GRID_DIR.none) {
    out.x = x;
    out.y = y;
    out.moved = false;
    return;
  }

  out.facing = dir;
  const { cols, rows, cellSize, halfArena } = config;
  const stepDist = speed * dt;
  const curCol = gridWorldToCell(x, halfArena, cellSize, cols);
  const curRow = gridWorldToCell(y, halfArena, cellSize, rows);
  const centerX = gridCellToWorld(curCol, halfArena, cellSize);
  const centerY = gridCellToWorld(curRow, halfArena, cellSize);

  let nextX = x;
  let nextY = y;

  if (dir === GRID_DIR.east || dir === GRID_DIR.west) {
    const dx = dir === GRID_DIR.east ? 1 : -1;
    const aheadCol = curCol + dx;
    const aheadOpen = gridInBounds(aheadCol, curRow, cols, rows) && !isBlocked(aheadCol, curRow, curCol, curRow);

    if (aheadOpen) {
      nextY = moveToward(y, centerY, stepDist);
      if (Math.abs(nextY - centerY) <= cellSize * LANE_ALIGN_THRESHOLD) {
        nextX = x + dx * stepDist;
      }
    } else {
      // Corner assist: if player is near an adjacent open lane, slide toward it
      const assistWindow = cellSize * (0.5 + cornerAssistTolerance);
      if (
        y < centerY
        && curRow - 1 >= 0
        && gridInBounds(aheadCol, curRow - 1, cols, rows)
        && !isBlocked(aheadCol, curRow - 1, curCol, curRow)
        && !isBlocked(curCol, curRow - 1, curCol, curRow)
      ) {
        const adjY = gridCellToWorld(curRow - 1, halfArena, cellSize);
        if (Math.abs(y - adjY) <= assistWindow) {
          nextY = moveToward(y, adjY, stepDist);
        }
      } else if (
        y > centerY
        && curRow + 1 < rows
        && gridInBounds(aheadCol, curRow + 1, cols, rows)
        && !isBlocked(aheadCol, curRow + 1, curCol, curRow)
        && !isBlocked(curCol, curRow + 1, curCol, curRow)
      ) {
        const adjY = gridCellToWorld(curRow + 1, halfArena, cellSize);
        if (Math.abs(y - adjY) <= assistWindow) {
          nextY = moveToward(y, adjY, stepDist);
        }
      }
      // Clamp against the blocked tile boundary at centerX
      if ((dx > 0 && nextX < centerX) || (dx < 0 && nextX > centerX)) {
        nextX = moveToward(x, centerX, stepDist);
      } else {
        nextX = dx > 0 ? Math.min(x, centerX) : Math.max(x, centerX);
      }
    }
  } else {
    const dy = dir === GRID_DIR.south ? 1 : -1;
    const aheadRow = curRow + dy;
    const aheadOpen = gridInBounds(curCol, aheadRow, cols, rows) && !isBlocked(curCol, aheadRow, curCol, curRow);

    if (aheadOpen) {
      nextX = moveToward(x, centerX, stepDist);
      if (Math.abs(nextX - centerX) <= cellSize * LANE_ALIGN_THRESHOLD) {
        nextY = y + dy * stepDist;
      }
    } else {
      const assistWindow = cellSize * (0.5 + cornerAssistTolerance);
      if (
        x < centerX
        && curCol - 1 >= 0
        && gridInBounds(curCol - 1, aheadRow, cols, rows)
        && !isBlocked(curCol - 1, aheadRow, curCol, curRow)
        && !isBlocked(curCol - 1, curRow, curCol, curRow)
      ) {
        const adjX = gridCellToWorld(curCol - 1, halfArena, cellSize);
        if (Math.abs(x - adjX) <= assistWindow) {
          nextX = moveToward(x, adjX, stepDist);
        }
      } else if (
        x > centerX
        && curCol + 1 < cols
        && gridInBounds(curCol + 1, aheadRow, cols, rows)
        && !isBlocked(curCol + 1, aheadRow, curCol, curRow)
        && !isBlocked(curCol + 1, curRow, curCol, curRow)
      ) {
        const adjX = gridCellToWorld(curCol + 1, halfArena, cellSize);
        if (Math.abs(x - adjX) <= assistWindow) {
          nextX = moveToward(x, adjX, stepDist);
        }
      }
      if ((dy > 0 && nextY < centerY) || (dy < 0 && nextY > centerY)) {
        nextY = moveToward(y, centerY, stepDist);
      } else {
        nextY = dy > 0 ? Math.min(y, centerY) : Math.max(y, centerY);
      }
    }
  }

  const minBound = -halfArena + cellSize * 0.5;
  const maxBound = halfArena - cellSize * 0.5;
  if (nextX < minBound) nextX = minBound;
  if (nextX > maxBound) nextX = maxBound;
  if (nextY < minBound) nextY = minBound;
  if (nextY > maxBound) nextY = maxBound;

  out.moved = nextX !== x || nextY !== y;
  out.x = nextX;
  out.y = nextY;
}
