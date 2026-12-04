import type { GridArenaConfig, GridCellCoord } from './types.ts';

export function gridWorldToCell(
  worldCoord: number,
  halfArena: number,
  cellSize: number,
  cellCount: number,
): number {
  const raw = Math.floor((worldCoord + halfArena) / cellSize);
  if (!(raw > 0)) return 0;
  if (raw >= cellCount - 1) return cellCount - 1;
  return raw;
}

export function gridCellToWorld(cellIndex: number, halfArena: number, cellSize: number): number {
  return -halfArena + (cellIndex + 0.5) * cellSize;
}

export function gridCellIndex(col: number, row: number, cols: number): number {
  return row * cols + col;
}

export function gridColOf(index: number, cols: number): number {
  return index % cols;
}

export function gridRowOf(index: number, cols: number): number {
  return (index / cols) | 0;
}

export function gridInBounds(col: number, row: number, cols: number, rows: number): boolean {
  return col >= 0 && col < cols && row >= 0 && row < rows;
}

export function gridTileUnderPoint(
  x: number,
  y: number,
  config: GridArenaConfig,
  out: GridCellCoord,
): GridCellCoord {
  out.col = gridWorldToCell(x, config.halfArena, config.cellSize, config.cols);
  out.row = gridWorldToCell(y, config.halfArena, config.cellSize, config.rows);
  return out;
}
