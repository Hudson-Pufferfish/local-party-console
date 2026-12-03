import { createFlowField2D, flowCellCenter, flowWorldToCell, type FlowGrid2D } from '@shared/physics/2d';
import { CYBER_CITADEL_CONSTANTS as C } from './constants.ts';
import type { FlowField } from './types.ts';

const GRID: FlowGrid2D = {
  cols: C.gridCols,
  rows: C.gridRows,
  cellSize: C.cellSize,
  halfArena: C.halfArena,
};

export function worldToCell(worldCoord: number): number {
  return flowWorldToCell(worldCoord, GRID.halfArena, GRID.cellSize, GRID.cols);
}

export function cellCenter(cellIndex: number): number {
  return flowCellCenter(cellIndex, GRID.halfArena, GRID.cellSize);
}

export function isCoreSeedCell(cx: number, cy: number): boolean {
  const xc = cellCenter(cx);
  const yc = cellCenter(cy);
  const r = C.coreRadius + C.cellSize * 0.5;
  return xc * xc + yc * yc <= r * r;
}

export function findNearestBarricadeCell(
  x: number,
  y: number,
  barCellX: Uint8Array,
  barCellY: Uint8Array,
  barActive: Uint8Array,
  capacity: number,
): number {
  let bestIdx = -1;
  let bestDistSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < capacity; i += 1) {
    if (barActive[i] === 0) continue;
    const bx = cellCenter(barCellX[i]!);
    const by = cellCenter(barCellY[i]!);
    const dx = bx - x;
    const dy = by - y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function createFlowField(): FlowField {
  return createFlowField2D(GRID, isCoreSeedCell);
}
