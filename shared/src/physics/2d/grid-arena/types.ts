export const GRID_TERRAIN = {
  empty: 0,
  hard: 1,
  soft: 2,
  closedWall: 3,
} as const;

export type GridTerrain = (typeof GRID_TERRAIN)[keyof typeof GRID_TERRAIN];

export const GRID_DIR = {
  none: -1,
  north: 0,
  east: 1,
  south: 2,
  west: 3,
} as const;

export type GridCardinalDir = 0 | 1 | 2 | 3;

export interface GridArenaConfig {
  readonly cols: number;
  readonly rows: number;
  readonly cellSize: number;
  readonly halfArena: number;
}

export interface GridCellCoord {
  col: number;
  row: number;
}

export interface GridLaneMoveOut {
  x: number;
  y: number;
  facing: GridCardinalDir;
  moved: boolean;
}

export type GridRayHitReason = 'empty' | 'soft' | 'stopper';

export interface GridSpawnPocket {
  readonly col: number;
  readonly row: number;
  readonly facing: GridCardinalDir;
  readonly clearTiles: readonly GridCellCoord[];
}
